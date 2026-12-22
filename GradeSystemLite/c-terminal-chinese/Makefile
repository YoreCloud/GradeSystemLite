# GradeSystemLite (Chinese edition) -- GCC build
#
# IMPORTANT: the source files are saved in GBK. With gcc the charset flags
# are REQUIRED, otherwise the second byte of a GBK汉字 may be 0x5C (backslash)
# and break string literals:
#   -finput-charset=GBK -fexec-charset=GBK
#
# Usage:
#   make          build bin/GradeSystemLite(.exe)
#   make run      build and run from this directory
#   make slim     build the comment-stripped slim variant
#   make clean    remove build artifacts
#
# MSVC users: use build.bat instead (do NOT add /utf-8).

CC      ?= gcc
CFLAGS  ?= -O2 -finput-charset=GBK -fexec-charset=GBK
LDLIBS  ?= -lm

ifeq ($(OS),Windows_NT)
  EXE := .exe
else
  EXE :=
endif

BIN := bin
SRC := src

.PHONY: all run slim clean

all: $(BIN)/GradeSystemLite$(EXE)

$(BIN)/GradeSystemLite$(EXE): $(SRC)/GradeSystemLite.c | $(BIN)
	$(CC) $(CFLAGS) -o $@ $< $(LDLIBS)

$(BIN)/GradeSystemLite-slim$(EXE): $(SRC)/GradeSystemLite-slim.c | $(BIN)
	$(CC) $(CFLAGS) -o $@ $< $(LDLIBS)

slim: $(BIN)/GradeSystemLite-slim$(EXE)

$(BIN):
	mkdir -p $(BIN)

run: all
	./$(BIN)/GradeSystemLite$(EXE)

clean:
	rm -f $(BIN)/GradeSystemLite$(EXE) $(BIN)/GradeSystemLite-slim$(EXE)