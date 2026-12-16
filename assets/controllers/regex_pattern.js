// What is left as written when a pattern is put in lower case, because its case is its meaning:
// an escape sequence ('\D' is the opposite of '\d'), with the name between braces of a property
// or of a code point ('\p{Lu}', '\x{C9}'), the letters that open a group ('(?P<year>', '(?U)')
// and a verb ('(*UTF8)').
const pieces = /(\\[pPxNo]\{[^}]*\}|\\[\s\S]|\(\?[A-Za-z^-]*|\(\*[^)]*)|[\s\S]/gu;

// The pattern of a 'regex' or 'notRegex' rule as the SQL binds it. The tree matches without
// regard to case ('/typed/iu'); the SQL gets there by comparing the field in lower case with a
// pattern in lower case. The letters of the pattern are lowered here, not by a lower(?) in the
// SQL: that one lowered the escape sequences too, and '^\D+$' then matched the values made of
// digits only, the opposite of what the tree matches. A letter written as its code ('\x41') is
// not a letter of the pattern and stays as typed.
export function toLowerCasePattern(pattern) {
    const typed = 'string' === typeof pattern ? pattern : String(pattern ?? '');

    return typed.replace(pieces, (piece, asWritten) => asWritten ?? piece.toLowerCase());
}
