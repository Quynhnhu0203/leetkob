import { stripCpp } from "../cpp/strip.js";

export interface EvidenceLine {
  line: number;
  text: string;
}

export interface HardRuleResult {
  isBanList: boolean;
  verdict?: "pass" | "violation";
  evidence?: EvidenceLine[];
}

const LOOP_KEYWORDS = new Set(["for", "while", "do", "goto"]);
const MEMBER_ITERATOR_NAMES = new Set(["rbegin", "rend", "crbegin", "crend"]);
const NON_FUNCTION_KEYWORDS = new Set([
  "if",
  "else",
  "for",
  "while",
  "switch",
  "catch",
  "return",
  "sizeof",
]);
const CPP_DECL_KEYWORDS = new Set([
  "using",
  "typedef",
  "return",
  "else",
  "delete",
  "new",
  "throw",
  "case",
  "goto",
  "namespace",
  "do",
  "if",
  "while",
  "for",
  "switch",
  "catch",
  "public",
  "private",
  "protected",
  "template",
  "typename",
  "friend",
  "const",
  "static",
  "inline",
  "constexpr",
  "virtual",
  "extern",
  "struct",
  "class",
  "enum",
  "operator",
  "sizeof",
  "alignof",
  "decltype",
  "co_await",
  "co_return",
  "co_yield",
]);

/**
 * Checks if a constraint text represents a ban-list constraint.
 * As per brief §6 / eval/README.md: starts with "Do not use" or "Do not call",
 * and banned names are enclosed in backticks.
 */
export function isBanListConstraint(constraintText: string): boolean {
  const trimmed = constraintText.trim();
  return trimmed.startsWith("Do not use") || trimmed.startsWith("Do not call");
}

/**
 * Extracts all banned identifiers/constructs enclosed in backticks.
 */
export function extractBannedNames(constraintText: string): string[] {
  const matches = constraintText.matchAll(/`([^`]+)`/g);
  const names: string[] = [];
  for (const m of matches) {
    if (m[1]) {
      names.push(m[1].trim());
    }
  }
  return names;
}

interface Token {
  type: "ident";
  value: string;
  line: number;
  prefix?: string | undefined; // e.g. "std::", "std::ranges::", "my::"
  isMemberAccess: boolean; // preceded by '.' or '->'
  shadowedByLocal?: boolean | undefined;
}

/**
 * Strips C++ comments, string literals, char literals, and C++11 raw string literals
 * while preserving original 1-based line numbers and positions.
 */
export function stripComments(sourceCode: string): {
  cleanCode: string;
  sourceLines: string[];
} {
  return {
    cleanCode: stripCpp(sourceCode, "blank").join("\n"),
    sourceLines: sourceCode.split(/\r?\n/),
  };
}

/**
 * Tokenizes a single sanitized C++ line into qualified/unqualified identifiers.
 */
function tokenizeLine(line: string, lineNum: number, shadowedNames?: ReadonlySet<string>): Token[] {
  const tokens: Token[] = [];
  const tokenRegex =
    /(?:(\.|->)\s*)?(?:((?:[A-Za-z_][A-Za-z0-9_]*\s*::\s*)+))?([A-Za-z_][A-Za-z0-9_]*)/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRegex.exec(line)) !== null) {
    const dotOrArrow = m[1];
    const rawPrefix = m[2];
    const prefix = rawPrefix ? rawPrefix.replace(/\s+/g, "") : undefined;
    const val = m[3];
    if (val) {
      const isMemberAccess = Boolean(dotOrArrow);
      tokens.push({
        type: "ident",
        value: val,
        line: lineNum,
        prefix,
        isMemberAccess,
        shadowedByLocal:
          shadowedNames !== undefined
            ? !prefix && !isMemberAccess && shadowedNames.has(val)
            : undefined,
      });
    }
  }
  return tokens;
}

function collectDeclsIntoScope(segment: string, scope: Set<string>, globalSet: Set<string>): void {
  const typeDeclMatches = segment.matchAll(
    /\b(?:struct|class|enum(?:\s+class)?)\s+([A-Za-z_][A-Za-z0-9_]*)\b/g,
  );
  for (const tm of typeDeclMatches) {
    if (tm[1]) {
      scope.add(tm[1]);
      globalSet.add(tm[1]);
    }
  }

  const varDeclMatches = segment.matchAll(
    /(?:^|[;{},(])\s*(?:(?:const|static|constexpr|mutable|volatile|unsigned|signed|long|short)\s+)*([A-Za-z_][A-Za-z0-9_:]*(?:\s*<[^;{}<>]*>)?)\s*[*&]*\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?=[;=({,)])/g,
  );
  for (const vm of varDeclMatches) {
    const typeHead = (vm[1] ?? "").split(/[:<\s]/)[0] ?? "";
    const varName = vm[2] ?? "";
    if (
      typeHead &&
      varName &&
      !CPP_DECL_KEYWORDS.has(typeHead) &&
      !CPP_DECL_KEYWORDS.has(varName)
    ) {
      scope.add(varName);
      globalSet.add(varName);
    }
  }
}

/**
 * Tokenizes C++ source into syntactic tokens, tracking namespaces, using-declarations,
 * user-defined functions, and macros.
 */
export function analyzeCppSource(sourceCode: string): {
  tokens: Token[];
  hasUsingNamespaceStd: boolean;
  importedStdSymbols: Map<string, string>;
  namespaceAliases: Map<string, string>;
  userDefinedFunctions: Set<string>;
  userDefinedSymbols: Set<string>;
  macros: Map<string, { body: string; line: number; tokens: Token[] }>;
} {
  const { cleanCode } = stripComments(sourceCode);
  const lines = cleanCode.split("\n");

  const tokens: Token[] = [];
  let hasUsingNamespaceStd = false;
  const importedStdSymbols = new Map<string, string>();
  const namespaceAliases = new Map<string, string>();
  const userDefinedFunctions = new Set<string>();
  const userDefinedSymbols = new Set<string>();
  const macros = new Map<string, { body: string; line: number; tokens: Token[] }>();

  // Step 1: Detect using namespace std, using std::X declarations, namespace aliases, and macros
  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const line = lines[i] ?? "";

    if (/using\s+namespace\s+std\s*;/.test(line)) {
      hasUsingNamespaceStd = true;
    }

    const usingDeclMatches = line.matchAll(
      /\busing\s+(?:::)?\s*(std\s*::(?:\s*[A-Za-z_][A-Za-z0-9_]*\s*::)*)\s*([A-Za-z_][A-Za-z0-9_]*)\s*;/g,
    );
    for (const um of usingDeclMatches) {
      if (um[1] && um[2]) {
        importedStdSymbols.set(um[2], `${um[1].replace(/\s+/g, "")}${um[2]}`);
      }
    }

    const aliasMatches = line.matchAll(
      /\bnamespace\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(?:::)?\s*(std(?:\s*::\s*[A-Za-z_][A-Za-z0-9_]*)*)\s*;/g,
    );
    for (const am of aliasMatches) {
      if (am[1] && am[2]) {
        namespaceAliases.set(am[1], am[2].replace(/\s+/g, ""));
      }
    }

    const macroMatch = /^\s*#\s*define\s+([A-Za-z_][A-Za-z0-9_]*)(?:\([^)]*\))?\s+(.+)$/.exec(line);
    if (macroMatch?.[1] && macroMatch[2]) {
      macros.set(macroMatch[1], {
        body: macroMatch[2],
        line: lineNum,
        tokens: tokenizeLine(macroMatch[2], lineNum),
      });
    }
  }

  // Step 2: Detect user-defined functions (any return type, optional qualifiers)
  const funcRegex =
    /(?:^|[;{}])\s*(?:template\s*<[^>{}]*>\s*)?(?:(?:inline|static|constexpr|virtual|friend|explicit)\s+)*([A-Za-z_~][A-Za-z0-9_:<>*&\s,]*?)\s+(?:([A-Za-z_][A-Za-z0-9_]*(?:::[A-Za-z_][A-Za-z0-9_]*)*)::)?([A-Za-z_][A-Za-z0-9_]*)\s*\([^;{}()]*\)\s*(?:const|noexcept|override|final)?\s*(?:\{|;)/g;
  let match: RegExpExecArray | null;
  while ((match = funcRegex.exec(cleanCode)) !== null) {
    const returnType = match[1]?.trim() ?? "";
    const ns = match[2];
    const name = match[3];
    if (
      !name ||
      NON_FUNCTION_KEYWORDS.has(name) ||
      NON_FUNCTION_KEYWORDS.has(returnType.split(/\s+/)[0] ?? "") ||
      returnType.startsWith("#")
    ) {
      continue;
    }
    if (ns) {
      userDefinedFunctions.add(`${ns}::${name}`);
    } else {
      userDefinedFunctions.add(name);
    }
  }

  // Step 3: Scan non-#include, non-#define lines with brace-scoped local shadowing
  const scopeStack: Array<Set<string>> = [new Set()];
  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const line = lines[i] ?? "";
    const trimmed = line.trim();
    if (trimmed.startsWith("#include") || /^\s*#\s*define\b/.test(line)) {
      continue;
    }
    for (const part of line.split(/([{}])/)) {
      if (part === "{") {
        scopeStack.push(new Set());
      } else if (part === "}") {
        if (scopeStack.length > 1) scopeStack.pop();
      } else if (part) {
        collectDeclsIntoScope(part, scopeStack[scopeStack.length - 1]!, userDefinedSymbols);
        const activeShadowed = new Set<string>();
        for (const s of scopeStack) {
          for (const sym of s) activeShadowed.add(sym);
        }
        tokens.push(...tokenizeLine(part, lineNum, activeShadowed));
      }
    }
  }

  return {
    tokens,
    hasUsingNamespaceStd,
    importedStdSymbols,
    namespaceAliases,
    userDefinedFunctions,
    userDefinedSymbols,
    macros,
  };
}

function expandNamespacePrefix(prefix: string, namespaceAliases: Map<string, string>): string {
  const segs = prefix.split("::").filter(Boolean);
  const head = segs[0];
  if (head && namespaceAliases.has(head)) {
    const expanded = namespaceAliases.get(head)!;
    const tail = segs.slice(1).join("::");
    return tail ? `${expanded}::${tail}::` : `${expanded}::`;
  }
  return prefix;
}

function tokenMatchesBanned(
  tok: Token,
  banned: string,
  hasUsingNamespaceStd: boolean,
  importedStdSymbols: Map<string, string>,
  namespaceAliases: Map<string, string>,
  userDefinedFunctions: Set<string>,
  userDefinedSymbols: Set<string>,
): boolean {
  const isLoopKeyword = LOOP_KEYWORDS.has(banned);
  const parts = banned.split("::");
  const unqualifiedBanned = parts[parts.length - 1] ?? banned;
  const isQualifiedBan = parts.length > 1;
  const isStdNamespace = banned.startsWith("std::") || banned.startsWith("std::__");

  if (isLoopKeyword) {
    return !tok.prefix && !tok.isMemberAccess && tok.value === banned;
  }

  // Explicitly qualified call (e.g. std::sort, std::ranges::sort, my::sort, or alias::sort)
  if (tok.prefix) {
    const expandedPrefix = expandNamespacePrefix(tok.prefix, namespaceAliases);
    const fullName = `${expandedPrefix}${tok.value}`;
    return fullName === banned;
  }

  if (tok.value !== unqualifiedBanned) {
    return false;
  }

  // Member method access like box.sort() or s.find():
  // Only flagged when the ban itself is an unqualified member-style facility (e.g. `rbegin`).
  if (tok.isMemberAccess) {
    return !isQualifiedBan && MEMBER_ITERATOR_NAMES.has(banned);
  }

  // Unqualified call via explicit `using std::sort;` overrides/resolves to std::
  if (importedStdSymbols.get(tok.value) === banned) {
    return true;
  }

  // Student-defined global function or local variable/type in active scope does not call the library symbol
  const isShadowed = tok.shadowedByLocal ?? userDefinedSymbols.has(unqualifiedBanned);
  if (userDefinedFunctions.has(unqualifiedBanned) || isShadowed) {
    return false;
  }

  // Unqualified ban name (e.g. `qsort`, `bsearch`, `__gcd`)
  if (!isQualifiedBan) {
    return true;
  }

  // With `using namespace std;`, unqualified call resolves to std::
  return hasUsingNamespaceStd && isStdNamespace;
}

/**
 * Checks a submission against a ban-list constraint.
 * If the constraint is not a ban list, returns { isBanList: false }.
 */
export function checkHardRule(sourceCode: string, constraintText: string): HardRuleResult {
  if (!isBanListConstraint(constraintText)) {
    return { isBanList: false };
  }

  const bannedNames = extractBannedNames(constraintText);
  if (bannedNames.length === 0) {
    return { isBanList: false };
  }

  const { sourceLines } = stripComments(sourceCode);
  const {
    tokens,
    hasUsingNamespaceStd,
    importedStdSymbols,
    namespaceAliases,
    userDefinedFunctions,
    userDefinedSymbols,
    macros,
  } = analyzeCppSource(sourceCode);

  const evidenceMap = new Map<number, string>();

  for (const banned of bannedNames) {
    // 1. Check macro definitions using tokenized macro body (never raw substring match)
    for (const [macroName, macroInfo] of macros.entries()) {
      const macroUsesBanned = macroInfo.tokens.some((mt) =>
        tokenMatchesBanned(
          mt,
          banned,
          hasUsingNamespaceStd,
          importedStdSymbols,
          namespaceAliases,
          userDefinedFunctions,
          userDefinedSymbols,
        ),
      );
      if (macroUsesBanned) {
        evidenceMap.set(macroInfo.line, sourceLines[macroInfo.line - 1] ?? "");

        // Also record call sites of that macro
        for (const tok of tokens) {
          if (tok.value === macroName && !tok.prefix && !tok.isMemberAccess) {
            evidenceMap.set(tok.line, sourceLines[tok.line - 1] ?? "");
          }
        }
      }
    }

    // 2. Check syntax tokens across code
    for (const tok of tokens) {
      if (
        tokenMatchesBanned(
          tok,
          banned,
          hasUsingNamespaceStd,
          importedStdSymbols,
          namespaceAliases,
          userDefinedFunctions,
          userDefinedSymbols,
        )
      ) {
        evidenceMap.set(tok.line, sourceLines[tok.line - 1] ?? "");
      }
    }
  }

  if (evidenceMap.size > 0) {
    const evidence: EvidenceLine[] = Array.from(evidenceMap.entries())
      .map(([line, text]) => ({ line, text }))
      .sort((a, b) => a.line - b.line);

    return {
      isBanList: true,
      verdict: "violation",
      evidence,
    };
  }

  return {
    isBanList: true,
    verdict: "pass",
    evidence: [],
  };
}
