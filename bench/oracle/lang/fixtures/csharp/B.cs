using System;
public interface IWorker { void Work(); }
public struct Point { public int X, Y; }
public class Worker : IWorker {
  public void Work() {}
}
