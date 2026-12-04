# -*- coding: utf-8 -*-
"""一键更新网页缓存版本号。

用法：
  python net/tools/bump.py                # 自动取今天 + 顺延 z 号
  python net/tools/bump.py 20261205z13    # 指定版本
  python net/tools/bump.py --check        # 只检查是否还有旧版本，不写文件

更新范围（共 12 处）：
  · The White Castle/index.html   9 处 ?v=...
  · net/client/play.html          3 处（mobile-shell.js / games.js / CACHE_V）
规则：所有 2026MMDDzN 形式的版本串统一替换；不碰 vendor/peerjs 的 1.5.4。
"""
import os, re, sys, datetime

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
FILES = [
    os.path.join(ROOT, 'The White Castle', 'index.html'),
    os.path.join(ROOT, 'net', 'client', 'play.html'),
]
VER_RE = re.compile(r'2026\d{4}z\d+')
ARG_RE = re.compile(r'^20\d{6}z\d+$')


def collect():
    found = []
    for p in FILES:
        if not os.path.isfile(p):
            continue
        with open(p, 'r', encoding='utf-8') as f:
            s = f.read()
        for m in VER_RE.finditer(s):
            found.append((p, m.group(0)))
    return found


def next_version(found):
    today = datetime.date.today().strftime('%Y%m%d')
    zs = [int(v.split('z')[1]) for _, v in found if v.startswith(today + 'z')]
    return f'{today}z{max(zs) + 1 if zs else 1}'


def main():
    found = collect()
    if '--check' in sys.argv:
        vers = sorted(set(v for _, v in found))
        print('版本串：' + (', '.join(vers) if vers else '（无）'))
        if len(vers) > 1:
            print('✗ 同一页面存在多个版本号，需要跑一次 bump.py')
            return 1
        print('✓ 版本号一致（%d 处）' % len(found))
        return 0

    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    new = args[0] if args else next_version(found)
    if not ARG_RE.match(new):
        print('版本格式应为 YYYYMMDDzN，例如 20261205z13')
        return 2

    total = 0
    for p in FILES:
        if not os.path.isfile(p):
            continue
        with open(p, 'r', encoding='utf-8') as f:
            s = f.read()
        s2, n = VER_RE.subn(new, s)
        if n:
            with open(p, 'w', encoding='utf-8', newline='') as f:
                f.write(s2)
            total += n
            print('%-42s %d 处 → %s' % (os.path.relpath(p, ROOT), n, new))
    print('完成：共 %d 处，版本 %s' % (total, new))
    # 重新读一遍，确保没有漏网
    left = sorted(set(v for _, v in collect()))
    if left != [new]:
        print('✗ 仍有残留版本：' + ', '.join(left))
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
