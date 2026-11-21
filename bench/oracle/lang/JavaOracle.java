// Ground truth for Java: javac's own parser (com.sun.source Trees API, parse only). stdin: JSON [[abs, rel], ...]; stdout: JSON {rel: [{kind,name,owner,start,end}]}.
// API surface = classes/interfaces/enums/records (owner = enclosing type chain), their methods and constructors, and fields (kind "const" for static final). Local/anonymous classes are skipped.
import com.sun.source.tree.*;
import com.sun.source.util.*;
import javax.tools.*;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.regex.*;

public class JavaOracle {
    static String esc(String s) { return s.replace("\\", "\\\\").replace("\"", "\\\""); }
    public static void main(String[] a) throws Exception {
        String in = new String(System.in.readAllBytes());
        List<String[]> pairs = new ArrayList<>();
        Matcher m = Pattern.compile("\\[\"((?:[^\"\\\\]|\\\\.)*)\",\\s*\"((?:[^\"\\\\]|\\\\.)*)\"\\]").matcher(in);
        while (m.find()) pairs.add(new String[]{m.group(1), m.group(2)});
        JavaCompiler jc = ToolProvider.getSystemJavaCompiler();
        StringBuilder out = new StringBuilder("{");
        boolean firstFile = true;
        for (String[] p : pairs) {
            try {
                StandardJavaFileManager fm = jc.getStandardFileManager(null, null, null);
                JavacTask task = (JavacTask) jc.getTask(null, fm, d -> {}, List.of("-proc:none"), null, fm.getJavaFileObjects(new File(p[0])));
                Iterable<? extends CompilationUnitTree> units = task.parse();
                Trees trees = Trees.instance(task);
                for (CompilationUnitTree cu : units) {
                    SourcePositions sp = trees.getSourcePositions();
                    LineMap lm = cu.getLineMap();
                    List<String> ds = new ArrayList<>();
                    new TreeScanner<Void, String>() {
                        long start(Tree t) { return sp.getStartPosition(cu, t); }
                        String rec(String kind, String name, String owner, Tree t, long s) {
                            long e = sp.getEndPosition(cu, t);
                            return String.format("{\"kind\":\"%s\",\"name\":\"%s\",\"owner\":%s,\"start\":%d,\"end\":%d}", kind, esc(name), owner == null ? "null" : "\"" + esc(owner) + "\"", lm.getLineNumber(s), lm.getLineNumber(Math.max(s, e - 1)));
                        }
                        public Void visitClass(ClassTree c, String owner) {
                            String name = c.getSimpleName().toString();
                            if (name.isEmpty()) return null;
                            long s = start(c);
                            // start line = line of the first modifier/annotation too? use the name line like ctags: find declaration keyword line
                            ds.add(rec("class", name, owner, c, declLine(c, s)));
                            String q = owner == null ? name : owner + "." + name;
                            for (Tree mem : c.getMembers()) {
                                if (mem instanceof ClassTree) visitClass((ClassTree) mem, q);
                                else if (mem instanceof MethodTree) {
                                    MethodTree mt = (MethodTree) mem;
                                    String mn = mt.getName().toString();
                                    if (mn.equals("<init>")) mn = name;
                                    ds.add(rec("method", mn, q, mt, nameLine(mt, mn, start(mt))));
                                } else if (mem instanceof VariableTree) {
                                    VariableTree v = (VariableTree) mem;
                                    boolean sf = v.getModifiers().getFlags().contains(javax.lang.model.element.Modifier.STATIC) && v.getModifiers().getFlags().contains(javax.lang.model.element.Modifier.FINAL);
                                    if (sf) ds.add(rec("const", v.getName().toString(), q, v, nameLine(v, v.getName().toString(), start(v))));
                                }
                            }
                            return null;
                        }
                        long declLine(ClassTree c, long s) { return nameLine(c, c.getSimpleName().toString(), s); }
                        long nameLine(Tree t, String name, long s) {
                            try {
                                String src = cu.getSourceFile().getCharContent(true).toString();
                                long e = sp.getEndPosition(cu, t);
                                int from = (int) s, to = (int) Math.min(src.length(), e);
                                Matcher mm = Pattern.compile("\\b" + Pattern.quote(name) + "\\b").matcher(src.substring(from, to));
                                // skip annotations/modifiers: first occurrence of the name that is followed by ( { = ; , < or whitespace-extends
                                while (mm.find()) { return from + mm.start(); }
                            } catch (IOException ex) {}
                            return s;
                        }
                    }.scan(cu.getTypeDecls(), null);
                    // reduce positions to lines
                    if (!firstFile) out.append(",");
                    firstFile = false;
                    out.append("\"").append(esc(p[1])).append("\":[");
                    for (int i = 0; i < ds.size(); i++) { if (i > 0) out.append(","); out.append(ds.get(i)); }
                    out.append("]");
                }
            } catch (Throwable t) { /* unparsable: nothing to grade */ }
        }
        out.append("}");
        System.out.print(out);
    }
}
