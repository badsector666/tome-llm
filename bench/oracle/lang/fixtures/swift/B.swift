protocol Worker { func work() }
extension Service { func extended() {} }
enum State { case new, done }
typealias Id = String
