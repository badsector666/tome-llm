import { describe, test, expect } from "bun:test";
import { rmSync } from "fs";
import { join } from "path";
import { withProject } from "./helpers.ts";
import { init } from "../src/snapshot/init.ts";
import { resolveImport } from "../src/core/imports.ts";

describe("project-file-aware import edges", () => {
  test("C# RootNamespace maps a namespace to a directory path conventions miss", async () => {
    await withProject({
      "App.csproj": "<Project><PropertyGroup><RootNamespace>MyApp</RootNamespace></PropertyGroup></Project>",
      "src/Program.cs": "using MyApp.Services.Token;\n",
      "src/Services/Token.cs": "namespace MyApp.Services { public class Token {} }\n",
    }, async (root) => {
      const snap = await init({ root });
      expect(snap.projectModules?.["cs:myapp"]).toBe("");
      expect(resolveImport(snap, "src/Program.cs", "MyApp.Services.Token")).toBe("src/Services/Token.cs");
      // resolution uses the snapshot only: the project file is no longer needed
      rmSync(join(root, "App.csproj"));
      expect(resolveImport(snap, "src/Program.cs", "MyApp.Services.Token")).toBe("src/Services/Token.cs");
    });
  });

  test("Swift Package.swift target path maps a module to a non-conventional Sources dir", async () => {
    await withProject({
      "Package.swift": '// swift-tools-version:5.9\nimport PackageDescription\nlet package = Package(name: "Root", targets: [.target(name: "MyKit", path: "Sources/KitCore")])',
      "Sources/App/main.swift": "import MyKit.Types.ID\n",
      "Sources/KitCore/Types/ID.swift": "public struct ID {}\n",
    }, async (root) => {
      const snap = await init({ root });
      expect(snap.projectModules?.["swift:mykit"]).toBe("Sources/KitCore");
      expect(resolveImport(snap, "Sources/App/main.swift", "MyKit.Types.ID")).toBe("Sources/KitCore/Types/ID.swift");
      rmSync(join(root, "Package.swift"));
      expect(resolveImport(snap, "Sources/App/main.swift", "MyKit.Types.ID")).toBe("Sources/KitCore/Types/ID.swift");
    });
  });

  test("path-convention resolution still works without project files", async () => {
    await withProject({
      "src/MyApp/Services/Token.cs": "namespace MyApp.Services { public class Token {} }\n",
      "src/Program.cs": "using MyApp.Services.Token;\n",
      "Sources/MyKit/ID.swift": "public struct ID {}\n",
      "Sources/App/main.swift": "import MyKit.Types.ID\n",
    }, async (root) => {
      const snap = await init({ root });
      expect(snap.projectModules ?? {}).toEqual({});
      expect(resolveImport(snap, "src/Program.cs", "MyApp.Services.Token")).toBe("src/MyApp/Services/Token.cs");
      expect(resolveImport(snap, "Sources/App/main.swift", "MyKit.Types.ID")).toBe("Sources/MyKit/ID.swift");
    });
  });
});
