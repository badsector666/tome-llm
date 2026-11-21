#!/usr/bin/env bash
# Generate tiny local corpora for the tree-sitter graders. Instant, offline, deterministic.
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
F="$HERE/fixtures"
rm -rf "$F"; mkdir -p "$F"
for L in csharp kotlin swift scala dart lua shell zig elixir haskell; do mkdir -p "$F/$L"; done

cat > "$F/csharp/A.cs" <<'EOF'
namespace Demo;
public class Service {
  private const int Limit = 3;
  public string Name { get; set; }
  public void Run(int x) { Helper(x); }
  private static void Helper(int x) {}
}
public enum State { New, Done }
EOF
cat > "$F/csharp/B.cs" <<'EOF'
using System;
public interface IWorker { void Work(); }
public struct Point { public int X, Y; }
public class Worker : IWorker {
  public void Work() {}
}
EOF

cat > "$F/kotlin/A.kt" <<'EOF'
package demo
class Service {
  companion object { const val LIMIT = 3 }
  fun run(x: Int): Int = x + 1
  private fun helper() {}
}
data class Point(val x: Int, val y: Int)
EOF
cat > "$F/kotlin/B.kt" <<'EOF'
interface Worker { fun work() }
object Registry {
  fun register(w: Worker) {}
}
typealias Id = String
EOF

cat > "$F/swift/A.swift" <<'EOF'
import Foundation
class Service {
  let limit = 3
  func run(x: Int) -> Int { return x + 1 }
  private func helper() {}
}
struct Point { var x: Int; var y: Int }
EOF
cat > "$F/swift/B.swift" <<'EOF'
protocol Worker { func work() }
extension Service { func extended() {} }
enum State { case new, done }
typealias Id = String
EOF

cat > "$F/scala/A.scala" <<'EOF'
package demo
class Service {
  val limit = 3
  def run(x: Int): Int = x + 1
}
object Registry { def register(s: Service) = {} }
trait Worker { def work(): Unit }
EOF
cat > "$F/scala/B.scala" <<'EOF'
case class Point(x: Int, y: Int)
enum State { case New, Done }
type Id = String
EOF

cat > "$F/dart/A.dart" <<'EOF'
library demo;
class Service {
  final int limit = 3;
  void run() {}
  int _helper() => 1;
}
abstract class Worker { void work(); }
EOF
cat > "$F/dart/B.dart" <<'EOF'
enum State { newState, done }
typedef Id = String;
int topLevel() => 1;
EOF

cat > "$F/lua/A.lua" <<'EOF'
local M = {}
function M.run(x) return x + 1 end
local function helper() end
return M
EOF
cat > "$F/lua/B.lua" <<'EOF'
function top() return 1 end
Worker = {}
function Worker:work() end
EOF

cat > "$F/shell/A.sh" <<'EOF'
#!/usr/bin/env bash
run() { echo hi; }
readonly LIMIT=3
EOF
cat > "$F/shell/B.sh" <<'EOF'
helper() { return 0; }
declare -r NAME=demo
EOF

cat > "$F/zig/A.zig" <<'EOF'
const std = @import("std");
pub fn main() void {}
pub const MAX: usize = 3;
pub const Point = struct { x: usize, y: usize };
EOF
cat > "$F/zig/B.zig" <<'EOF'
pub fn add(a: i32, b: i32) i32 { return a + b; }
pub const State = enum { new, done };
EOF

cat > "$F/elixir/A.ex" <<'EOF'
defmodule Demo.Service do
  @limit 3
  def run(x), do: x + 1
  defp helper(), do: :ok
end
EOF
cat > "$F/elixir/B.ex" <<'EOF'
defmodule Demo.Worker do
  def work(), do: :ok
end
EOF

cat > "$F/haskell/A.hs" <<'EOF'
module Main where
data Point = Point Int Int
foo :: Int -> Int
foo x = x + 1
EOF
cat > "$F/haskell/B.hs" <<'EOF'
module Lib where
class Worker a where
  work :: a -> Int
type Id = Int
EOF

echo "fixtures written to $F"
