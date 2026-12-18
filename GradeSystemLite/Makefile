# GradeSystemLite — cross-platform GCC build (Windows / Linux / macOS)
# Usage:
#   make          build bin/GradeSystemLite(.exe)
#   make run      build and run from the project root
#   make slim     build the comment-stripped slim variant
#   make clean    remove build artifacts

CC      ?= cc
CFLAGS  ?= -std=c17 -O2 -Wall
LDLIBS  ?= -lm

# Windows executables carry a .exe suffix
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