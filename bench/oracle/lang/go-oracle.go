// Ground truth for Go: declarations from go/parser + go/ast. stdin: JSON [[abs, rel], ...]; stdout: JSON {rel: [{kind,name,owner,start,end}]}.
// API surface = top-level funcs, methods (owner = receiver type), type specs, interface methods, top-level const specs.
package main

import (
	"encoding/json"
	"go/ast"
	"go/parser"
	"go/token"
	"os"
)

type D struct {
	Kind  string `json:"kind"`
	Name  string `json:"name"`
	Owner string `json:"owner,omitempty"`
	Start int    `json:"start"`
	End   int    `json:"end"`
}

func recv(e ast.Expr) string {
	switch t := e.(type) {
	case *ast.StarExpr:
		return recv(t.X)
	case *ast.IndexExpr:
		return recv(t.X)
	case *ast.IndexListExpr:
		return recv(t.X)
	case *ast.Ident:
		return t.Name
	}
	return ""
}

func main() {
	var pairs [][2]string
	json.NewDecoder(os.Stdin).Decode(&pairs)
	out := map[string][]D{}
	for _, p := range pairs {
		fs := token.NewFileSet()
		f, err := parser.ParseFile(fs, p[0], nil, parser.SkipObjectResolution)
		if err != nil {
			continue
		}
		ln := func(n ast.Node) (int, int) { return fs.Position(n.Pos()).Line, fs.Position(n.End()).Line }
		ds := []D{}
		for _, d := range f.Decls {
			switch x := d.(type) {
			case *ast.FuncDecl:
				s, e := ln(x)
				if x.Recv != nil && len(x.Recv.List) > 0 {
					ds = append(ds, D{"method", x.Name.Name, recv(x.Recv.List[0].Type), s, e})
				} else {
					ds = append(ds, D{"fn", x.Name.Name, "", s, e})
				}
			case *ast.GenDecl:
				for _, sp := range x.Specs {
					switch y := sp.(type) {
					case *ast.TypeSpec:
						s, e := ln(y)
						if x.Lparen == token.NoPos {
							s, e = ln(x)
						}
						ds = append(ds, D{"type", y.Name.Name, "", s, e})
						if it, ok := y.Type.(*ast.InterfaceType); ok {
							for _, m := range it.Methods.List {
								if _, isFn := m.Type.(*ast.FuncType); isFn {
									for _, nm := range m.Names {
										ms, me := ln(m)
										ds = append(ds, D{"method", nm.Name, y.Name.Name, ms, me})
									}
								}
							}
						}
					case *ast.ValueSpec:
						if x.Tok == token.CONST {
							s, e := ln(y)
							for _, nm := range y.Names {
								ds = append(ds, D{"const", nm.Name, "", s, e})
							}
						}
					}
				}
			}
		}
		out[p[1]] = ds
	}
	json.NewEncoder(os.Stdout).Encode(out)
}
