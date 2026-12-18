# -*- coding: utf-8 -*-
"""把 data/ 里的 UTF-8 数据转成 data-lite/ 里的 GBK 数据。

为什么需要这一步
    原项目（bin\\GradeSystem.exe）自己写了 UTF-8 解码，所以它的 CSV 存 UTF-8。
    大一上版（bin\\GradeSystemLite.exe）全文按 GBK 处理，读不懂 UTF-8 的中文，
    会显示成乱码 —— 所以给它单独准备一份 GBK 的数据。

用法
    在 grade-system 目录下执行：  python tools/to_gbk.py
    只转 4 个 CSV，不动原项目 data/ 里的任何一个字节。
"""
import os
import sys

SRC = "data"
DST = "data-lite"
FILES = ["students.csv", "courses.csv", "scores.csv", "exams.csv"]


def main():
    if not os.path.isdir(SRC):
        print("[x] 找不到 %s 目录，请在 grade-system 目录下运行本脚本" % SRC)
        return 1
    if not os.path.isdir(DST):
        os.makedirs(DST)

    for name in FILES:
        s = os.path.join(SRC, name)
        d = os.path.join(DST, name)
        if not os.path.isfile(s):
            print("[!] 跳过（源文件不存在）：%s" % s)
            continue
        raw = open(s, "rb").read()
        try:
            txt = raw.decode("utf-8")
        except UnicodeDecodeError:
            # 已经是 GBK，直接拷
            open(d, "wb").write(raw)
            print("[=] 已经是 GBK，直接复制：%s" % d)
            continue
        try:
            out = txt.encode("gbk")
        except UnicodeEncodeError as e:
            print("[x] %s 里有 GBK 表示不了的字符：%s" % (name, e))
            return 1
        open(d, "wb").write(out)
        print("[ok] %-14s %6d 字节 → %6d 字节（UTF-8 → GBK）"
              % (name, len(raw), len(out)))

    print("\n完成。数据在 %s\\，用记事本打开应该是正常中文（编码显示为 ANSI）。" % DST)
    return 0


if __name__ == "__main__":
    sys.exit(main())
