<?php
// Ground truth for PHP: declarations from nikic/PHP-Parser (set PHP_PARSER to its lib/ dir, loaded via a tiny PSR-4 autoloader).
// stdin: JSON [[abs, rel], ...]; stdout: JSON {rel: [{kind,name,owner,start,end}]}.
// API surface = functions, classes/interfaces/traits/enums (owner = namespace-free type name), their methods and constants, and top-level `const`.
$lib = getenv('PHP_PARSER') ?: '/tmp/php/PHP-Parser-heads-master/lib';
spl_autoload_register(function ($c) use ($lib) {
    if (strncmp($c, 'PhpParser\\', 10) === 0) { $f = $lib . '/' . str_replace('\\', '/', $c) . '.php'; if (is_file($f)) require $f; }
});
use PhpParser\ParserFactory;
use PhpParser\Node;
use PhpParser\Node\Stmt;

$parser = (new ParserFactory())->createForNewestSupportedVersion();
function walk(array $nodes, ?string $owner, array &$out): void {
    foreach ($nodes as $n) {
        if ($n instanceof Stmt\Namespace_) { walk($n->stmts, null, $out); continue; }
        if ($n instanceof Stmt\Function_) $out[] = ['kind' => 'fn', 'name' => $n->name->toString(), 'owner' => null, 'start' => $n->name->getStartLine(), 'end' => $n->getEndLine()];
        elseif ($n instanceof Stmt\ClassLike && $n->name !== null) {
            $name = $n->name->toString();
            $out[] = ['kind' => 'class', 'name' => $name, 'owner' => null, 'start' => $n->name->getStartLine(), 'end' => $n->getEndLine()];
            foreach ($n->stmts as $m) {
                if ($m instanceof Stmt\ClassMethod) $out[] = ['kind' => 'method', 'name' => $m->name->toString(), 'owner' => $name, 'start' => $m->name->getStartLine(), 'end' => $m->getEndLine()];
                elseif ($m instanceof Stmt\ClassConst) foreach ($m->consts as $c) $out[] = ['kind' => 'const', 'name' => $c->name->toString(), 'owner' => $name, 'start' => $c->name->getStartLine(), 'end' => $c->getEndLine()];
                elseif ($m instanceof Stmt\EnumCase) $out[] = ['kind' => 'const', 'name' => $m->name->toString(), 'owner' => $name, 'start' => $m->name->getStartLine(), 'end' => $m->getEndLine()];
            }
        } elseif ($n instanceof Stmt\Const_) foreach ($n->consts as $c) $out[] = ['kind' => 'const', 'name' => $c->name->toString(), 'owner' => null, 'start' => $c->name->getStartLine(), 'end' => $c->getEndLine()];
    }
}
$result = [];
foreach (json_decode(stream_get_contents(STDIN), true) as [$abs, $rel]) {
    try { $stmts = $parser->parse(file_get_contents($abs)); } catch (\Throwable $e) { continue; }
    if ($stmts === null) continue;
    $out = []; walk($stmts, null, $out); $result[$rel] = $out;
}
echo json_encode($result);
