#!/usr/bin/env python3
"""vychitka-sync — держит папку книги «Вычитки» вровень с GitHub.

Телефон (APK) пишет прямо в GitHub, «Вычитка» на компьютере — в папку книги на
диске. Служба связывает их: сохранённое в папке через полминуты уходит в GitHub,
правки с телефона подтягиваются в папку.

Только безопасные шаги git:
- коммитятся лишь файлы книги (source/, translation/, variants/ — *.md;
  outline.json, book.json, vychitka-notes.json) и только после паузы в правках;
- чужие правки сливаются сначала в памяти (git merge-tree): если две стороны
  правили одно место, рабочие файлы не трогаются, маркеров конфликта в тексте
  не бывает, ничего не затирается — служба останавливается и сообщает;
- работает только на основной ветке и когда git не занят другим делом.

Папка статей на вычитку ("content": "md" в настройках) — то же самое для статей: в GitHub
уходят все *.md папки и её подпапок (кроме скрытых), телефон открывает их в режиме статьи.

Команды:
  vychitka-sync run                основной цикл (служба systemd)
  vychitka-sync once [--force]     один проход по всем книгам
  vychitka-sync status             что с книгами сейчас
  vychitka-sync pause [минут]      приостановить (по умолчанию 60 минут)
  vychitka-sync resume             снять паузу
  vychitka-sync link ПАПКА АДРЕС [--content md]
                                   связать папку с репозиторием GitHub и дописать её в настройки
Настройки: ~/.config/vychitka-sync.json —
  {"repos": [{"path": "...", "branch": "main"}, {"path": "...", "content": "md"}]}
Служба сама перечитывает настройки, когда файл меняется.
Состояние книги для «Вычитки»: <книга>/.git/vychitka-sync.json
"""
import argparse
import datetime
import json
import os
import pathlib
import subprocess
import sys
import time

CONFIG = pathlib.Path(os.environ.get("VYCHITKA_SYNC_CONFIG", "~/.config/vychitka-sync.json")).expanduser()
CONTENT_DIRS = ("source/", "translation/", "variants/")
CONTENT_FILES = ("outline.json", "book.json", "vychitka-notes.json")
TICK = 5           # секунд между проверками папки
FETCH_EVERY = 30   # секунд между запросами к GitHub
QUIET = 15         # секунд без правок перед коммитом: не отправляем недописанное слово
BUSY_MARKS = ("MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "BISECT_LOG",
              "rebase-merge", "rebase-apply", "index.lock")
NETWORK_HINTS = ("Could not resolve", "Connection timed out", "Network is unreachable",
                 "Connection refused", "Connection closed", "Temporary failure", "Operation timed out")


class GitError(Exception):
    pass


def now_iso():
    return datetime.datetime.now().astimezone().isoformat(timespec="seconds")


def log(book, text):
    print(f"{datetime.datetime.now():%Y-%m-%d %H:%M:%S} {book}: {text}", flush=True)


def git(repo, *args, check=True, timeout=120):
    env = dict(os.environ, GIT_TERMINAL_PROMPT="0", GIT_OPTIONAL_LOCKS="0", LC_ALL="C.UTF-8")
    env.setdefault("GIT_SSH_COMMAND", "ssh -o BatchMode=yes -o ConnectTimeout=15")
    r = subprocess.run(["git", "-c", "core.quotePath=false", "-C", str(repo), *args],
                       capture_output=True, text=True, encoding="utf-8", errors="surrogateescape",
                       timeout=timeout, env=env)
    if check and r.returncode != 0:
        raise GitError((r.stderr or r.stdout).strip() or f"git {args[0]}: код {r.returncode}")
    return r


def is_content(path, content="book"):
    if content == "md":   # папка статей: любые .md, кроме лежащих в скрытых папках
        return path.endswith(".md") and not any(part.startswith(".") for part in path.split("/"))
    if path in CONTENT_FILES:
        return True
    return path.startswith(CONTENT_DIRS) and path.endswith(".md")


def describe(paths, content="book"):
    names = []
    for p in paths:
        stem = p.rsplit("/", 1)[-1].removesuffix(".md")
        if content == "md":
            names.append(stem)
        elif p.startswith("translation/"):
            names.append("перевод " + stem)
        elif p.startswith("source/"):
            names.append("оригинал " + stem)
        elif p.startswith("variants/"):
            names.append("вариант " + stem)
        else:
            names.append(p)
    names = list(dict.fromkeys(names))
    return ", ".join(names[:5]) + (f" и ещё {len(names) - 5}" if len(names) > 5 else "")


def notify(text):
    if os.environ.get("VYCHITKA_SYNC_NOTIFY", "1") == "0":
        return
    try:
        subprocess.run(["napomni", text], capture_output=True, timeout=60)
    except Exception as e:  # сигнал — не главное, синхронизация идёт дальше
        print("napomni не сработал:", e, flush=True)


class Book:
    def __init__(self, path, branch="main", quiet=QUIET, content="book"):
        self.path = pathlib.Path(path).expanduser()
        self.branch = branch or "main"
        self.quiet = quiet
        self.content = content if content == "md" else "book"
        self.what = "статьи" if self.content == "md" else "книга"
        self.remote_empty = False
        self.last_fetch = 0.0
        self.incident = None
        self.last_state = None

    @property
    def name(self):
        return self.path.name

    @property
    def gitdir(self):
        return self.path / ".git"

    # ---- состояние для «Вычитки» и для команды status ----
    def read_status(self):
        try:
            return json.loads((self.gitdir / "vychitka-sync.json").read_text("utf-8"))
        except Exception:
            return {}

    def write_status(self, state, message, **extra):
        old = self.read_status()
        data = {"state": state, "message": message, "at": now_iso(), "branch": self.branch}
        for key in ("lastPush", "lastPull"):
            if old.get(key):
                data[key] = old[key]
        data.update(extra)
        tmp = self.gitdir / "vychitka-sync.json.tmp"
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), "utf-8")
        os.replace(tmp, self.gitdir / "vychitka-sync.json")
        if (state, message) != self.last_state:
            self.last_state = (state, message)
            log(self.name, f"{state}: {message}")
        return data

    def pause_file(self):
        return self.gitdir / "vychitka-sync-pause"

    def paused_until(self):
        try:
            until = float(self.pause_file().read_text().strip())
        except Exception:
            return 0
        if until <= time.time():
            self.pause_file().unlink(missing_ok=True)
            return 0
        return until

    def busy(self):
        return next((m for m in BUSY_MARKS if (self.gitdir / m).exists()), None)

    def changes(self):
        """Изменённые файлы книги в папке и признак незавершённого слияния."""
        scope = [] if self.content == "md" else ["--", *CONTENT_DIRS, *CONTENT_FILES]
        r = git(self.path, "status", "--porcelain=v1", "-z", "--untracked-files=all", *scope)
        items = r.stdout.split("\0")
        files, conflicted, i = [], False, 0
        while i < len(items):
            item = items[i]
            i += 1
            if len(item) < 4:
                continue
            xy, path = item[:2], item[3:]
            if "U" in xy or xy in ("AA", "DD"):
                conflicted = True
            if xy[0] in "RC" and i < len(items):
                files.append(items[i])  # исходное имя переименованного файла
                i += 1
            files.append(path)
        return [p for p in dict.fromkeys(files) if is_content(p, self.content)], conflicted

    def has_commits(self):
        return git(self.path, "rev-parse", "--verify", "--quiet", "HEAD", check=False).returncode == 0

    def counts(self):
        if self.remote_empty:   # в только что созданном репозитории ветки ещё нет: всё своё — к отправке
            return (1 if self.has_commits() else 0), 0
        if not self.has_commits():   # папку только что связали: своего нет, чужое — всё, что на GitHub
            return 0, 1
        r = git(self.path, "rev-list", "--left-right", "--count", f"HEAD...origin/{self.branch}")
        ahead, behind = (int(x) for x in r.stdout.split())
        return ahead, behind

    def fetch(self):
        try:
            git(self.path, "fetch", "--quiet", "--no-tags", "origin",
                f"+refs/heads/{self.branch}:refs/remotes/origin/{self.branch}", timeout=90)
            self.remote_empty = False
        except GitError as e:
            if "couldn't find remote ref" not in str(e):
                raise
            self.remote_empty = True
        self.last_fetch = time.time()

    def changed_between(self, old, new):
        r = git(self.path, "diff", "--name-only", "-z", old, new)
        return [p for p in r.stdout.split("\0") if p]

    def raise_incident(self, key, text):
        if self.incident != key:
            self.incident = key
            notify(text)

    # ---- один проход ----
    def tick(self, force=False):
        if not (self.gitdir / "HEAD").exists():
            return self.write_status("error", "Папка книги не найдена или это не git-репозиторий")
        until = self.paused_until()
        if until:
            when = datetime.datetime.fromtimestamp(until).strftime("%H:%M")
            return self.write_status("paused", f"Синхронизация на паузе до {when}")
        branch = git(self.path, "symbolic-ref", "--short", "-q", "HEAD", check=False).stdout.strip()
        if branch != self.branch:
            return self.write_status("branch", f"Открыта ветка «{branch or 'без имени'}» — синхронизация ждёт возврата на «{self.branch}»")
        mark = self.busy()
        if mark:
            return self.write_status("busy", "Git занят другим делом — подожду")
        # «Вычитка» просит не ждать опроса: вернулись к окну — забрать, ушли — отправить сразу.
        request = self.gitdir / "vychitka-sync-now"
        if request.exists():
            try:
                asked = request.read_text("utf-8").strip()
            except OSError:
                asked = ""
            request.unlink(missing_ok=True)
            force = force or asked == "push"
            self.last_fetch = 0

        # 1. Сохранённое в папке → коммит, когда правки затихли
        files, conflicted = self.changes()
        if conflicted:
            return self.write_status("busy", "В папке незавершённое слияние — подожду")
        committed = False
        if files:
            stamps = [(self.path / p).stat().st_mtime for p in files if (self.path / p).exists()]
            wait = self.quiet - (time.time() - max(stamps)) if stamps else 0
            if wait > 0 and not force:
                self.write_status("waiting", "Сохранено в папке — отправлю в GitHub, когда правки затихнут",
                                  pending=len(files))
            else:
                git(self.path, "add", "-A", "--", *files)
                git(self.path, "commit", "--quiet", "--only", "-m",
                    "Вычитка (компьютер): " + describe(files, self.content), "--", *files)
                committed = True
                log(self.name, "коммит: " + describe(files, self.content))
                files = []

        # 2. Свежее с GitHub
        if force or committed or time.time() - self.last_fetch >= FETCH_EVERY:
            try:
                self.fetch()
            except GitError as e:
                offline = any(h in str(e) for h in NETWORK_HINTS)
                return self.write_status("offline" if offline else "error",
                                         "Нет связи с GitHub — отправлю, когда появится" if offline
                                         else "GitHub не ответил: " + str(e)[:300], pending=len(files))
        ahead, behind = self.counts()

        if behind and not self.has_commits():
            # Пустая папка, связанная с репозиторием, где уже есть статьи: просто берём их.
            r = git(self.path, "merge", "--ff-only", "--quiet", f"origin/{self.branch}", check=False)
            if r.returncode != 0:
                return self.write_status("waiting", "Правки с GitHub ждут: в папке лежат файлы с теми же именами",
                                         detail=r.stderr.strip()[:300])
            self.write_status("pulled", "Подтянуто с GitHub", lastPull=now_iso())
            ahead, behind = self.counts()
        if behind:
            head = git(self.path, "rev-parse", "HEAD").stdout.strip()
            if not ahead:
                target = f"origin/{self.branch}"
            else:
                # Слияние в памяти: рабочие файлы меняются, только если оно чистое.
                r = git(self.path, "merge-tree", "--write-tree", "--name-only", "HEAD",
                        f"origin/{self.branch}", check=False)
                lines = r.stdout.split("\n")
                if r.returncode == 1:
                    clash = []
                    for line in lines[1:]:
                        if not line:
                            break
                        clash.append(line)
                    text = (f"Вычитка, {self.what} «{self.name}»: один и тот же текст правили на телефоне и на компьютере "
                            f"({describe(clash, self.content) or 'файлы'}). Ничего не затёрто, синхронизация остановлена. "
                            f"Скажите любой сессии: «разреши конфликт синхронизации {self.name}».")
                    self.raise_incident("conflict:" + ",".join(clash), text)
                    return self.write_status("conflict", "Правки телефона и компьютера столкнулись — нужна помощь сессии",
                                             files=clash)
                if r.returncode != 0:
                    raise GitError(r.stderr.strip() or "merge-tree не сработал")
                merged = git(self.path, "commit-tree", lines[0], "-p", "HEAD", "-p", f"origin/{self.branch}",
                             "-m", "Вычитка: объединены правки компьютера и телефона").stdout.strip()
                target = merged
            r = git(self.path, "merge", "--ff-only", "--quiet", target, check=False)
            if r.returncode != 0:
                return self.write_status("waiting", "Правки с GitHub ждут: в папке ещё не отправлены те же файлы",
                                         detail=r.stderr.strip()[:300])
            pulled = self.changed_between(head, "HEAD")
            self.write_status("pulled", "Подтянуты правки с GitHub: "
                              + describe([p for p in pulled if is_content(p, self.content)] or pulled, self.content),
                              lastPull=now_iso())
            ahead, behind = self.counts()

        # 3. Своё → GitHub
        if ahead and not behind:
            r = git(self.path, "push", "--quiet", "origin", f"HEAD:refs/heads/{self.branch}", check=False, timeout=120)
            if r.returncode != 0:
                self.last_fetch = 0  # кто-то успел раньше — заберём его правки на следующем проходе
                offline = any(h in r.stderr for h in NETWORK_HINTS)
                return self.write_status("offline" if offline else "waiting",
                                         "Нет связи с GitHub — отправлю, когда появится" if offline
                                         else "GitHub пока не принял — повторю", detail=r.stderr.strip()[:300])
            log(self.name, "отправлено в GitHub")
            self.write_status("pushed", "Отправлено в GitHub", lastPush=now_iso())

        self.incident = None
        if files:
            return self.write_status("waiting", "Сохранено в папке — отправлю в GitHub, когда правки затихнут",
                                     pending=len(files))
        return self.write_status("ok", "Всё совпадает с GitHub")


def load_books(args):
    if getattr(args, "repo", None):
        return [Book(args.repo, args.branch, args.quiet, args.content)]
    try:
        cfg = json.loads(CONFIG.read_text("utf-8"))
    except FileNotFoundError:
        sys.exit(f"Нет настроек: {CONFIG}")
    return [Book(r["path"], r.get("branch", "main"), args.quiet, r.get("content", "book")) for r in cfg.get("repos", [])]


def link(folder, url, branch, content):
    """Связать папку с репозиторием GitHub и дописать её в настройки службы."""
    path = pathlib.Path(folder).expanduser().resolve()
    path.mkdir(parents=True, exist_ok=True)
    if not (path / ".git").exists():
        git(path, "init", "--quiet", "-b", branch)
    current = git(path, "remote", "get-url", "origin", check=False).stdout.strip()
    if current and current != url:
        sys.exit(f"Папка уже связана с другим репозиторием: {current}")
    if not current:
        git(path, "remote", "add", "origin", url)
    try:
        cfg = json.loads(CONFIG.read_text("utf-8"))
    except FileNotFoundError:
        cfg = {"repos": []}
    repos = cfg.setdefault("repos", [])
    if not any(pathlib.Path(r["path"]).expanduser().resolve() == path for r in repos):
        entry = {"path": str(path), "branch": branch}
        if content == "md":
            entry["content"] = "md"
        repos.append(entry)
        CONFIG.parent.mkdir(parents=True, exist_ok=True)
        tmp = CONFIG.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(cfg, ensure_ascii=False, indent=1) + "\n", "utf-8")
        os.replace(tmp, CONFIG)
    book = Book(path, branch, 0, content)
    book.tick(force=True)
    print(f"{book.name}: {book.read_status().get('message', '')}")


def main():
    ap = argparse.ArgumentParser(prog="vychitka-sync", description="Папки книг «Вычитки» ↔ GitHub")
    ap.add_argument("command", choices=["run", "once", "status", "pause", "resume", "link"])
    ap.add_argument("minutes", nargs="?", default="60", help="минуты паузы; у link — папка")
    ap.add_argument("url", nargs="?", help="у link — адрес репозитория (git@github.com:владелец/название.git)")
    ap.add_argument("--repo", help="одна книга вместо списка из настроек")
    ap.add_argument("--content", choices=["book", "md"], default="book", help="md — папка статей: все *.md")
    ap.add_argument("--branch", default="main")
    ap.add_argument("--quiet", type=float, default=QUIET, help="секунд без правок перед коммитом")
    ap.add_argument("--force", action="store_true", help="не ждать тишины и сразу спросить GitHub")
    args = ap.parse_args()
    if args.command == "link":
        if not args.url:
            sys.exit("Нужны папка и адрес репозитория: vychitka-sync link ПАПКА АДРЕС [--content md]")
        link(args.minutes, args.url, args.branch, args.content)
        return
    args.minutes = float(args.minutes)
    books = load_books(args)

    if args.command == "status":
        for b in books:
            s = b.read_status()
            print(f"{b.name}: {s.get('message', 'служба ещё не запускалась')}"
                  + (f" · отправлено {s['lastPush'][11:16]}" if s.get("lastPush") else "")
                  + (f" · подтянуто {s['lastPull'][11:16]}" if s.get("lastPull") else ""))
        return
    if args.command == "pause":
        for b in books:
            b.pause_file().write_text(str(time.time() + args.minutes * 60))
            print(f"{b.name}: пауза на {args.minutes:g} мин")
        return
    if args.command == "resume":
        for b in books:
            b.pause_file().unlink(missing_ok=True)
            print(f"{b.name}: пауза снята")
        return

    def one_pass(force):
        for b in books:
            try:
                b.tick(force)
            except Exception as e:  # одна книга не останавливает остальные
                try:
                    b.write_status("error", "Ошибка синхронизации: " + str(e)[:300])
                except Exception:
                    log(b.name, "ошибка: " + str(e))

    if args.command == "once":
        one_pass(args.force)
        return

    def stamp():
        try:
            return CONFIG.stat().st_mtime
        except OSError:
            return 0

    seen = stamp()
    while True:
        # Новая папка в настройках (vychitka-sync link) подхватывается без перезапуска службы.
        if not args.repo and stamp() != seen:
            seen = stamp()
            try:
                known = {str(b.path): b for b in books}
                fresh = load_books(args)
                books[:] = [known.get(str(b.path), b) if known.get(str(b.path)) and known[str(b.path)].content == b.content
                            and known[str(b.path)].branch == b.branch else b for b in fresh]
            except (SystemExit, Exception) as e:   # недописанный файл настроек — работаем по прежним
                print("настройки не перечитаны:", e, flush=True)
        one_pass(False)
        time.sleep(TICK)


if __name__ == "__main__":
    main()
