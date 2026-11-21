import Foundation
class Service {
  let limit = 3
  func run(x: Int) -> Int { return x + 1 }
  private func helper() {}
}
struct Point { var x: Int; var y: Int }
