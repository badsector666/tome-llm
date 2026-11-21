namespace Demo;
public class Service {
  private const int Limit = 3;
  public string Name { get; set; }
  public void Run(int x) { Helper(x); }
  private static void Helper(int x) {}
}
public enum State { New, Done }
