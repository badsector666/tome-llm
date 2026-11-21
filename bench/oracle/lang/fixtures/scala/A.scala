package demo
class Service {
  val limit = 3
  def run(x: Int): Int = x + 1
}
object Registry { def register(s: Service) = {} }
trait Worker { def work(): Unit }
