# Ground truth for Ruby: declarations from Ripper (the parser inside MRI). stdin: JSON [[abs, rel], ...]; stdout: JSON {rel: [{kind,name,owner,start,end}]}.
# API surface = classes/modules (owner = enclosing class/module chain), `def` / `def self.x` in them (also at top level), constants assigned in them.
require "json"
require "ripper"

def const_name(n)
  case n[0]
  when :const_ref, :var_ref, :var_field then n[1][1]
  when :const_path_ref then "#{const_name(n[1])}.#{n[2][1]}"
  when :top_const_ref then n[1][1]
  end
end

# Ripper gives start positions only; the end line comes from matching `end` by indentation-independent token scan below.
def ends_for(src)
  stack = []
  ends = {}
  toks = Ripper.lex(src)
  prev_kw = nil
  toks.each_with_index do |(pos, type, tok, _state), i|
    next unless type == :on_kw
    line = pos[0]
    case tok
    when "class", "module", "def", "begin", "case", "if", "unless", "while", "until", "for", "do"
      mod = %w[if unless while until].include?(tok) && !statement_start?(toks, i)
      next if mod
      next if tok == "class" && toks[i - 1] && toks[i - 1][2] == "<<" # class << self handled as a block too
      stack << [tok, line]
    when "end"
      k, s = stack.pop
      ends[[k, s]] = line if k
    end
  end
  ends
end

def statement_start?(toks, i)
  j = i - 1
  j -= 1 while j >= 0 && [:on_sp].include?(toks[j][1])
  return true if j < 0
  t = toks[j]
  t[1] == :on_nl || t[1] == :on_ignored_nl || t[1] == :on_semicolon || t[1] == :on_comment || (t[1] == :on_kw && %w[then do else begin].include?(t[2])) || t[1] == :on_lparen || t[1] == :on_op && %w[= || && ? :].include?(t[2]) || t[1] == :on_comma
end

def first_const_line(n)
  return nil unless n.is_a?(Array)
  return n[2][0] if n[0] == :@const
  n.each { |c| l = first_const_line(c); return l if l }
  nil
end

def walk(node, owner, out, ends)
  return unless node.is_a?(Array)
  case node[0]
  when :class, :module
    nm = const_name(node[1]) or return
    full = owner ? "#{owner}.#{nm}" : nm
    line = first_const_line(node[1])
    out << { kind: "class", name: nm, owner: owner, start: line, end: ends[[node[0].to_s, line]] || line }
    body = node[0] == :class ? node[3] : node[2]
    walk(body, full, out, ends)
    return
  when :def
    nm = node[1][1]
    line = node[1][2][0]
    out << { kind: owner ? "method" : "fn", name: nm, owner: owner, start: line, end: ends[["def", line]] || line }
    return
  when :defs
    nm = node[3][1]
    line = node[3][2][0]
    out << { kind: "method", name: nm, owner: owner, start: line, end: ends[["def", line]] || line }
    return
  when :assign
    t = node[1]
    if t[0] == :var_field && t[1][0] == :@const
      line = t[1][2][0]
      out << { kind: "const", name: t[1][1], owner: owner, start: line, end: line }
    end
    return
  end
  node.each { |c| walk(c, owner, out, ends) if c.is_a?(Array) }
end

result = {}
JSON.parse($stdin.read).each do |abs, rel|
  src = File.read(abs, mode: "rb").force_encoding("UTF-8")
  next unless src.valid_encoding?
  sexp = Ripper.sexp(src)
  next unless sexp
  out = []
  walk(sexp, nil, out, ends_for(src))
  result[rel] = out
rescue StandardError
  next
end
puts JSON.generate(result)
