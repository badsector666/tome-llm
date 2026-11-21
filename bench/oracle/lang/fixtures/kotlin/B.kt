interface Worker { fun work() }
object Registry {
  fun register(w: Worker) {}
}
typealias Id = String
