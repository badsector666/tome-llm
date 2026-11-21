#!/usr/bin/env bash
# Grade every supported language against its independent reference parser and write bench/results/languages.md.
#   bash bench/oracle/lang/run-all.sh                 # everything whose toolchain is installed
#   LANGS="go java" N=500 bash bench/oracle/lang/run-all.sh
# Needs: bun, git, curl. Per language (skipped with a note when missing): go | cargo | javac+java | php | ruby | python3 + libclang (pip install libclang or apt install python3-clang) | python3 + `pip install tree-sitter tree-sitter-language-pack`.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../../.." && pwd)"
WORK="${WORK:-$ROOT/bench/work/lang}"; N="${N:-1500}"; OUT="$ROOT/bench/results/languages.md"
LANGS="${LANGS:-go rust java php ruby c cpp csharp kotlin swift scala dart lua shell zig elixir haskell}"
mkdir -p "$WORK" "$ROOT/bench/results"; export GO_ORACLE="$WORK/go-oracle" JAVA_ORACLE_DIR="$WORK/java-oracle" RUST_ORACLE="$WORK/rust-oracle"
have() { command -v "$1" >/dev/null 2>&1; }
clone() { [ -d "$WORK/$1" ] || git clone -q --depth 1 "$2" "$WORK/$1" 2>/dev/null || echo "  (clone failed: $2)"; }
{ echo "# Language accuracy (generated $(date -u +%F) by bench/oracle/lang/run-all.sh)"; echo; echo '```'; } > "$OUT"
run() { echo "== $1" | tee -a "$OUT"; bun "$HERE/run.mjs" "$1" "$N" 2>&1 | grep -E "^[a-z]+:|recall|start mismatches|end mismatches" | cut -c1-240 | tee -a "$OUT"; }
skip() { echo "== $1: skipped ($2)" | tee -a "$OUT"; }
for L in $LANGS; do
  case $L in
    go) have go || { skip go "go not installed"; continue; }; export GO_CORPUS="$(go env GOROOT)/src"; run go ;;
    rust) have cargo || { skip rust "cargo not installed"; continue; }
      [ -x "$RUST_ORACLE" ] || (cd "$HERE/rust-oracle" && cargo build --release -q && cp target/release/rust-oracle "$RUST_ORACLE" && rm -rf target)
      clone rust-lib https://github.com/rust-lang/rust.git; export RUST_CORPUS="$WORK/rust-lib/library"; run rust ;;
    java) have javac || { skip java "javac not installed"; continue; }
      mkdir -p "$JAVA_ORACLE_DIR" && javac -d "$JAVA_ORACLE_DIR" "$HERE/JavaOracle.java"
      SRCZIP="$(dirname "$(dirname "$(readlink -f "$(command -v javac)")")")/lib/src.zip"
      [ -f "$SRCZIP" ] || { skip java "no src.zip in the JDK (install the JDK sources)"; continue; }
      [ -d "$WORK/java-src" ] || (mkdir -p "$WORK/java-src" && cd "$WORK/java-src" && python3 -c "import zipfile,sys;zipfile.ZipFile(sys.argv[1]).extractall('.', [n for n in zipfile.ZipFile(sys.argv[1]).namelist() if n.startswith(('java.base/java/','java.base/javax/','java.desktop/','java.xml/'))])" "$SRCZIP")
      export JAVA_CORPUS="$WORK/java-src"; run java ;;
    php) have php || { skip php "php not installed"; continue; }
      clone php-parser https://github.com/nikic/PHP-Parser.git; clone symfony https://github.com/symfony/symfony.git
      export PHP_PARSER="$WORK/php-parser/lib" PHP_CORPUS="$WORK/symfony/src"; run php ;;
    ruby) have ruby || { skip ruby "ruby not installed"; continue; }; export RUBY_CORPUS="$(ruby -e 'print RbConfig::CONFIG["rubylibdir"]')"; run ruby ;;
    c|cpp) have python3 && python3 -c "import clang.cindex" 2>/dev/null || { skip $L "python3 clang bindings missing"; continue; }
      if [ $L = c ]; then clone redis https://github.com/redis/redis.git; export C_CORPUS="$WORK/redis/src"; else clone leveldb https://github.com/google/leveldb.git; export CPP_CORPUS="$WORK/leveldb"; fi; run $L ;;
    csharp|kotlin|swift|scala|dart|lua|shell|zig|elixir|haskell) python3 -c "import tree_sitter_language_pack" 2>/dev/null || { skip $L "pip install tree-sitter tree-sitter-language-pack"; continue; }
      if [ "${FULL:-0}" = 1 ]; then
        case $L in
          csharp) clone newtonsoft https://github.com/JamesNK/Newtonsoft.Json.git; export CS_CORPUS="$WORK/newtonsoft/Src" ;;
          kotlin) clone koin https://github.com/InsertKoinIO/koin.git; clone kdt https://github.com/Kotlin/kotlinx-datetime.git; export KT_CORPUS="$WORK/koin,$WORK/kdt" ;;
          swift) clone alamofire https://github.com/Alamofire/Alamofire.git; export SWIFT_CORPUS="$WORK/alamofire/Source" ;;
          scala) clone cats-effect https://github.com/typelevel/cats-effect.git; export SCALA_CORPUS="$WORK/cats-effect" ;;
          dart) clone dart-http https://github.com/dart-lang/http.git; export DART_CORPUS="$WORK/dart-http" ;;
          lua) clone plenary https://github.com/nvim-lua/plenary.nvim.git; export LUA_CORPUS="$WORK/plenary" ;;
          shell) clone ohmyzsh https://github.com/ohmyzsh/ohmyzsh.git; export SHELL_CORPUS="$WORK/ohmyzsh" ;;
          zig) clone zig https://github.com/ziglang/zig.git; export ZIG_CORPUS="$WORK/zig/lib/std" ;;
          elixir) clone elixir https://github.com/elixir-lang/elixir.git; export ELIXIR_CORPUS="$WORK/elixir/lib" ;;
          haskell) clone containers https://github.com/haskell/containers.git; export HASKELL_CORPUS="$WORK/containers" ;;
        esac
      else
        [ -d "$HERE/fixtures/$L" ] || bash "$HERE/make-fixtures.sh" >/dev/null
        case $L in
          csharp) export CS_CORPUS="$HERE/fixtures/$L" ;;
          kotlin) export KT_CORPUS="$HERE/fixtures/$L" ;;
          swift) export SWIFT_CORPUS="$HERE/fixtures/$L" ;;
          scala) export SCALA_CORPUS="$HERE/fixtures/$L" ;;
          dart) export DART_CORPUS="$HERE/fixtures/$L" ;;
          lua) export LUA_CORPUS="$HERE/fixtures/$L" ;;
          shell) export SHELL_CORPUS="$HERE/fixtures/$L" ;;
          zig) export ZIG_CORPUS="$HERE/fixtures/$L" ;;
          elixir) export ELIXIR_CORPUS="$HERE/fixtures/$L" ;;
          haskell) export HASKELL_CORPUS="$HERE/fixtures/$L" ;;
        esac
      fi; run $L ;;
  esac
done
echo '```' >> "$OUT"; echo; echo "written: $OUT"
