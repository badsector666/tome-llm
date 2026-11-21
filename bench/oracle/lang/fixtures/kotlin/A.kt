package demo
class Service {
  companion object { const val LIMIT = 3 }
  fun run(x: Int): Int = x + 1
  private fun helper() {}
}
data class Point(val x: Int, val y: Int)
