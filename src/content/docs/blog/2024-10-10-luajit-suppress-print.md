---
title: 在 LuaJIT 编译期屏蔽 print：源码改造与放弃上线的工程复盘
date: 2024-10-10
authors: ser3ndipityz
featured: true
tags:
  - Lua
  - LuaJIT
  - 源码剖析
  - nshm
excerpt: 记录一次在 LuaJIT 编译阶段跳过 print 参数字节码生成的源码改造：4 种方案对比、完整 C 实现与语法副作用，以及最终出于线上稳定性考量放弃部署的复盘。
---

## 背景：LuaJIT 的单遍编译机制

在 LuaJIT 中，词法分析、语法分析和字节码生成这三个阶段并不是分开进行的：

- 一个 statement 先进行词法分析（`lex_scan`）得到当前 `LexToken`，随后根据当前 `LexToken` 和前置 `LexToken` **同步进行**语法分析与字节码生成。因此解析某一部分代码（例如函数参数）的同时，就会直接把对应指令 emit 到寄存器，而不是等整条 statement 解析完再统一 emit 字节码。
- 注释与长注释是在词法分析（`lex_scan`）获取 `LexToken` 时直接跳过的。

## 需求与四种方案对比

需求背景是屏蔽线上 Lua 代码中的 `print` 函数调用。当时评估了四种方案：

1. **静态代码检查 + 自动提单**：在静态检查阶段检测 `print` 调用并自动开单给责任人处理。
   - 未采用原因：治标不治本，且开单流转沟通成本较高。
2. **在词法分析阶段跳过**：当检测到 `TK_name` 为 `"print"` 时，在词法层直接把整个函数调用的 `LexToken` 跳过。
   - 未采用原因：需要对所有 `TK_name` 做 `memcmp`，开销和职责都不合理；而且判断函数调用的 Token 边界本质上属于语法分析逻辑，不应侵入词法分析阶段。
3. **在 `parse_call_assign` 层彻底省略调用字节码**：检测到函数名为 `"print"` 时，替换 `expr_primary` 逻辑，只做语法分析、不生成任何函数调用字节码。
   - 未采用原因：结合 LuaJIT 的 `parse_call_assign` 源码结构，需要改动 `expr_primary` 签名并将“是否为 `print`”的状态透传回 `parse_call_assign`，破坏了 LuaJIT 原有函数定义与代码结构的一致性；另一方面，保留一个无参 `print()` 调用本身的字节码开销很小。
4. **在语法分析阶段替换 `parse_args`（最终采用）**：当检测到全局函数调用名为 `"print"` 时，用自定义的 `discard_args` 替代 `parse_args`，**只做参数语法分析、不生成参数求值字节码**——即 `print(...)` 最终编译生成的字节码等价于无参调用 `print()`。

## 实现：用 `discard_args` 替代 `parse_args`

### 核心思路

在主表达式解析函数 `expr_primary` 中，如果 `LexToken` 是全局变量（`VGLOBAL`），检测其名称是否为 `"print"`；如果紧跟函数调用括号 `'('` 且命中，则走 `discard_args` 分支替代 `parse_args`。

围绕该分支，新增了一组只消费 Token、不 emit 字节码的语法跳过函数：
`discard_args`、`skip_args`、`skip_expr_simple`、`skip_expr_unop`、`skip_expr`。

### 完整 C 实现

```c
/* Forward declaration. */
static BinOpr skip_expr(LexState *ls);

static void skip_args(LexState *ls)
{
  const BCLine line = ls->linenumber;
  if (ls->tok == '(') {
#if !LJ_52
    if (line != ls->lastline)
      err_syntax(ls, LJ_ERR_XAMBIG);
#endif
    lj_lex_next(ls);
    if (ls->tok != ')') {  /* f(...). */
      do {
        skip_expr(ls);
      } while (lex_opt(ls, ','));
    }
    lex_match(ls, ')', '(', line);
  } else {
    err_syntax(ls, LJ_ERR_XFUNARG);
    return;  /* Silence compiler. */
  }
}

/* Discard function argument list. */
static void discard_args(LexState *ls, ExpDesc *e)
{
  FuncState *fs = ls->fs;
  const BCLine line = ls->linenumber;
  skip_args(ls);
  lua_assert(e->k == VNONRELOC);
  const BCReg base = e->u.s.info;  /* Base register for call. */
  BCIns ins = BCINS_ABC(BC_CALL, base, 2, fs->freereg - base - LJ_FR2);
  expr_init(e, VCALL, bcemit_INS(fs, ins));
  e->u.s.aux = base;
  fs->bcbase[fs->pc - 1].line = line;
  fs->freereg = base+1;  /* Leave one result by default. */
}

/* Parse primary expression. */
static void expr_primary(LexState *ls, ExpDesc *v)
{
  FuncState *fs = ls->fs;
  uint8_t detect_print = 0;
  /* Parse prefix expression. */
  if (ls->tok == '(') {
    BCLine line = ls->linenumber;
    lj_lex_next(ls);
    expr(ls, v);
    lex_match(ls, ')', '(', line);
    expr_discharge(ls->fs, v);
  } else if (ls->tok == TK_name || (!LJ_52 && ls->tok == TK_goto)) {
    var_lookup(ls, v);
    if (v->k == VGLOBAL)
      detect_print = v->u.sval->len == 5 && memcmp((const char*)(v->u.sval + 1), "print", 5) == 0;
  } else {
    err_syntax(ls, LJ_ERR_XSYMBOL);
  }
  for (;;) {  /* Parse multiple expression suffixes. */
    if (ls->tok == '.') {
      expr_field(ls, v);
    } else if (ls->tok == '[') {
      ExpDesc key;
      expr_toanyreg(fs, v);
      expr_bracket(ls, &key);
      expr_index(fs, v, &key);
    } else if (ls->tok == ':') {
      ExpDesc key;
      lj_lex_next(ls);
      expr_str(ls, &key);
      bcemit_method(fs, v, &key);
      parse_args(ls, v);
    } else if (ls->tok == '(' || ls->tok == TK_string || ls->tok == '{') {
      expr_tonextreg(fs, v);
      if (LJ_FR2) bcreg_reserve(fs, 1);
      if (detect_print && ls->tok == '(') /* Ignore args of print(...). */
        discard_args(ls, v);
      else
        parse_args(ls, v);
    } else {
      break;
    }
  }
}

static void skip_expr_simple(LexState *ls)
{
  switch (ls->tok) {
  case TK_number:
  case TK_string:
  case TK_nil:
  case TK_true:
  case TK_false:
  case TK_dots:
    break;
  case '{':  /* Table constructor. */
    BCLine line = ls->linenumber;
    lex_check(ls, '{');
    while (ls->tok != '}') {
      if (ls->tok == '[') {
        lj_lex_next(ls);  /* Skip '['. */
        skip_expr(ls);
        lex_check(ls, ']');
        lex_check(ls, '=');
      } else if ((ls->tok == TK_name || (!LJ_52 && ls->tok == TK_goto)) &&
           lj_lex_lookahead(ls) == '=') {
        lj_lex_next(ls);
        lex_check(ls, '=');
      }
      skip_expr(ls);
      if (!lex_opt(ls, ',') && !lex_opt(ls, ';')) break;
    }
    lex_match(ls, '}', '{', line);
    return;
  case TK_function:
    err_syntax(ls, LJ_ERR_BADVAL);  /* function define not supported. */
    return;
  default:
    if (ls->tok == '(') {
      BCLine line = ls->linenumber;
      lj_lex_next(ls);
      skip_expr(ls);
      lex_match(ls, ')', '(', line);
    } else if (ls->tok == TK_name || (!LJ_52 && ls->tok == TK_goto)) {
      lj_lex_next(ls);
    } else {
      err_syntax(ls, LJ_ERR_XSYMBOL);
    }
    for (;;) {  /* Parse multiple expression suffixes. */
      if (ls->tok == '.') {
        lj_lex_next(ls);
        lj_lex_next(ls);
      } else if (ls->tok == '[') {
        lj_lex_next(ls);  /* Skip '['. */
        skip_expr(ls);
        lex_check(ls, ']');
      } else if (ls->tok == ':') {
        lj_lex_next(ls);
        lj_lex_next(ls);
        skip_args(ls);
      } else if (ls->tok == '(' || ls->tok == TK_string || ls->tok == '{') {
        skip_args(ls);
      } else {
        break;
      }
    }
    return;
  }
  lj_lex_next(ls);
}

static void skip_expr_unop(LexState *ls)
{
  if (ls->tok == TK_not || ls->tok == '-' || ls->tok == '#') {
    lj_lex_next(ls);
    skip_expr(ls);
  } else {
    skip_expr_simple(ls);
  }
}

static BinOpr skip_expr(LexState *ls)
{
  skip_expr_unop(ls);
  BinOpr op = token2binop(ls->tok);
  while (op != OPR_NOBINOPR) {
    lj_lex_next(ls);
    op = skip_expr(ls);
  }
  return op;
}
```

## 副作用与边界情况

该实现有一个明确的语法限制：**不支持在 `print` 参数中直接写匿名函数定义**。

原因是遇到 `function` 定义时必须回到最顶层的语句解析入口 `parse_stat`，要把从 `parse_stat` 到 `parse_args` 的整条语法分析链路都重写一遍无字节码版本；而其他参数语法都只需要走 `expr` 表达式解析。考虑到在 `print(...)` 里内联定义函数虽然语法合法但几乎没有实际意义，这里直接将其实现为语法报错 `LJ_ERR_BADVAL`：

![print 参数中定义函数触发 LJ_ERR_BADVAL 报错示例](../../../assets/luajit-print-badval.png)

## 为什么最终没有上线

从项目稳定性的角度，这套方案实现完成后**最终没有部署到线上**，主要出于两点考量：

1. **`print` 是内网非常关键的调试测试手段**。如果通过编译参数仅在外网屏蔽 `print`，会导致内网和外网运行不同的 LuaJIT 代码分支，存在“外网问题难以在内网测试暴露”的隐患；而且也不可能为了这个需求单独划出一套内网服务器开启该编译开关。
2. **外网服务器同样经常需要收集 `print` 输出流用于排查问题**。

## 参考资料

- [理解 LuaJIT：一个简单程序的执行过程](https://www.less-bug.com/posts/inside-luajit-the-execution-process-of-a-simple-program/)
