export var LANGUAGES = [
  {
    id: 'javascript',
    name: 'JavaScript',
    extensions: ['.js', '.mjs', '.cjs'],
    mimeTypes: ['text/javascript'],
    keywords: ['async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do', 'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'function', 'if', 'import', 'in', 'instanceof', 'let', 'new', 'null', 'of', 'return', 'super', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'undefined', 'var', 'void', 'while', 'with', 'yield'],
    lineComment: '//',
    blockCommentStart: '/*',
    blockCommentEnd: '*/',
    indentOnPaste: true,
  },
  {
    id: 'typescript',
    name: 'TypeScript',
    extensions: ['.ts', '.tsx'],
    mimeTypes: ['text/typescript'],
    keywords: ['abstract', 'any', 'async', 'await', 'boolean', 'break', 'case', 'catch', 'class', 'const', 'constructor', 'continue', 'debugger', 'declare', 'default', 'delete', 'do', 'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'function', 'if', 'implements', 'import', 'in', 'infer', 'instanceof', 'interface', 'is', 'keyof', 'let', 'module', 'namespace', 'never', 'new', 'null', 'number', 'of', 'package', 'private', 'protected', 'public', 'readonly', 'record', 'return', 'satisfies', 'static', 'string', 'super', 'switch', 'symbol', 'this', 'throw', 'true', 'try', 'type', 'typeof', 'undefined', 'unique', 'unknown', 'var', 'void', 'while', 'with', 'yield'],
    lineComment: '//',
    blockCommentStart: '/*',
    blockCommentEnd: '*/',
    indentOnPaste: true,
  },
  {
    id: 'python',
    name: 'Python',
    extensions: ['.py'],
    mimeTypes: ['text/x-python'],
    keywords: ['False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield', 'self', 'cls'],
    lineComment: '#',
    blockCommentStart: null,
    blockCommentEnd: null,
    indentOnPaste: true,
  },
  {
    id: 'java',
    name: 'Java',
    extensions: ['.java'],
    mimeTypes: ['text/x-java'],
    keywords: ['abstract', 'assert', 'boolean', 'break', 'byte', 'case', 'catch', 'char', 'class', 'const', 'continue', 'default', 'do', 'double', 'else', 'enum', 'extends', 'false', 'final', 'finally', 'float', 'for', 'goto', 'if', 'implements', 'import', 'instanceof', 'int', 'interface', 'long', 'native', 'new', 'null', 'package', 'private', 'protected', 'public', 'return', 'short', 'static', 'strictfp', 'super', 'switch', 'synchronized', 'this', 'throw', 'throws', 'transient', 'true', 'try', 'void', 'volatile', 'while', 'var', 'record', 'sealed', 'permits', 'yield'],
    lineComment: '//',
    blockCommentStart: '/*',
    blockCommentEnd: '*/',
    indentOnPaste: true,
  },
  {
    id: 'c',
    name: 'C',
    extensions: ['.c', '.h'],
    mimeTypes: ['text/x-csrc'],
    keywords: ['auto', 'break', 'case', 'char', 'const', 'continue', 'default', 'do', 'double', 'else', 'enum', 'extern', 'float', 'for', 'goto', 'if', 'inline', 'int', 'long', 'register', 'restrict', 'return', 'short', 'signed', 'sizeof', 'static', 'struct', 'switch', 'typedef', 'union', 'unsigned', 'void', 'volatile', 'while', '_Alignas', '_Atomic', '_Bool', '_Complex', '_Generic', '_Imaginary', '_Noreturn', '_Static_assert'],
    lineComment: '//',
    blockCommentStart: '/*',
    blockCommentEnd: '*/',
    indentOnPaste: true,
  },
  {
    id: 'cpp',
    name: 'C++',
    extensions: ['.cpp', '.cc', '.cxx', '.hpp', '.h', '.hh'],
    mimeTypes: ['text/x-c++src'],
    keywords: ['alignas', 'alignof', 'and', 'and_eq', 'asm', 'auto', 'bitand', 'bitor', 'bool', 'break', 'case', 'catch', 'char', 'char8_t', 'char16_t', 'char32_t', 'class', 'compl', 'concept', 'const', 'consteval', 'constexpr', 'constinit', 'continue', 'co_await', 'co_return', 'co_yield', 'decltype', 'default', 'delete', 'do', 'double', 'dynamic_cast', 'else', 'enum', 'explicit', 'export', 'extern', 'false', 'float', 'for', 'friend', 'goto', 'if', 'inline', 'int', 'long', 'mutable', 'namespace', 'new', 'noexcept', 'not', 'not_eq', 'nullptr', 'operator', 'or', 'or_eq', 'override', 'private', 'protected', 'public', 'register', 'reinterpret_cast', 'requires', 'return', 'short', 'signed', 'sizeof', 'static', 'static_assert', 'static_cast', 'struct', 'switch', 'template', 'this', 'throw', 'true', 'try', 'typedef', 'typeid', 'typename', 'union', 'unsigned', 'using', 'virtual', 'void', 'volatile', 'wchar_t', 'while', 'xor', 'xor_eq', 'int8_t', 'uint8_t', 'int16_t', 'uint16_t', 'int32_t', 'uint32_t', 'int64_t', 'uint64_t', 'size_t', 'ssize_t', 'ptrdiff_t', 'nullptr_t'],
    lineComment: '//',
    blockCommentStart: '/*',
    blockCommentEnd: '*/',
    indentOnPaste: true,
  },
  {
    id: 'csharp',
    name: 'C#',
    extensions: ['.cs'],
    mimeTypes: ['text/x-csharp'],
    keywords: ['abstract', 'as', 'async', 'await', 'base', 'bool', 'break', 'byte', 'case', 'catch', 'char', 'checked', 'class', 'const', 'continue', 'decimal', 'default', 'delegate', 'do', 'double', 'else', 'enum', 'event', 'explicit', 'extern', 'false', 'finally', 'fixed', 'float', 'for', 'foreach', 'if', 'implicit', 'in', 'int', 'interface', 'internal', 'is', 'lock', 'long', 'namespace', 'new', 'null', 'object', 'operator', 'out', 'override', 'params', 'private', 'protected', 'public', 'readonly', 'ref', 'return', 'sbyte', 'sealed', 'short', 'sizeof', 'stackalloc', 'static', 'string', 'struct', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'uint', 'ulong', 'unchecked', 'unsafe', 'ushort', 'using', 'virtual', 'void', 'volatile', 'while', 'get', 'set', 'new', 'yield', 'partial', 'where', 'from', 'select', 'group', 'into', 'orderby', 'let', 'join', 'on', 'equals', 'by'],
    lineComment: '//',
    blockCommentStart: '/*',
    blockCommentEnd: '*/',
    indentOnPaste: true,
  },
  {
    id: 'go',
    name: 'Go',
    extensions: ['.go'],
    mimeTypes: ['text/x-go'],
    keywords: ['break', 'case', 'chan', 'const', 'continue', 'default', 'defer', 'else', 'fallthrough', 'for', 'func', 'go', 'goto', 'if', 'import', 'interface', 'map', 'package', 'range', 'return', 'select', 'struct', 'switch', 'type', 'var', 'true', 'false', 'nil', 'int', 'int8', 'int16', 'int32', 'int64', 'uint', 'uint8', 'uint16', 'uint32', 'uint64', 'float32', 'float64', 'complex64', 'complex128', 'byte', 'rune', 'string', 'bool', 'error', 'uintptr', 'any'],
    lineComment: '//',
    blockCommentStart: '/*',
    blockCommentEnd: '*/',
    indentOnPaste: true,
  },
  {
    id: 'rust',
    name: 'Rust',
    extensions: ['.rs'],
    mimeTypes: ['text/x-rust'],
    keywords: ['Self', 'abstract', 'as', 'async', 'await', 'become', 'box', 'break', 'const', 'continue', 'crate', 'do', 'dyn', 'else', 'enum', 'extern', 'false', 'final', 'fn', 'for', 'if', 'impl', 'in', 'let', 'loop', 'macro', 'match', 'mod', 'move', 'mut', 'override', 'priv', 'pub', 'ref', 'return', 'self', 'static', 'struct', 'super', 'trait', 'true', 'try', 'type', 'typeof', 'unsafe', 'use', 'virtual', 'where', 'while', 'yield', 'i8', 'i16', 'i32', 'i64', 'i128', 'isize', 'u8', 'u16', 'u32', 'u64', 'u128', 'usize', 'f32', 'f64', 'bool', 'char', 'str', 'String', 'Vec', 'Option', 'Result'],
    lineComment: '//',
    blockCommentStart: '/*',
    blockCommentEnd: '*/',
    indentOnPaste: true,
  },
  {
    id: 'ruby',
    name: 'Ruby',
    extensions: ['.rb'],
    mimeTypes: ['text/x-ruby'],
    keywords: ['BEGIN', 'END', 'alias', 'and', 'begin', 'break', 'case', 'class', 'def', 'defined', 'do', 'else', 'elsif', 'end', 'ensure', 'false', 'for', 'if', 'in', 'module', 'next', 'nil', 'not', 'or', 'redo', 'rescue', 'retry', 'return', 'self', 'super', 'then', 'true', 'undef', 'unless', 'until', 'when', 'while', 'yield', '__ENCODING__', '__END__', '__FILE__', '__LINE__'],
    lineComment: '#',
    blockCommentStart: '=begin',
    blockCommentEnd: '=end',
    indentOnPaste: true,
  },
  {
    id: 'php',
    name: 'PHP',
    extensions: ['.php'],
    mimeTypes: ['text/x-php'],
    keywords: ['__CLASS__', '__DIR__', '__FILE__', '__FUNCTION__', '__LINE__', '__METHOD__', '__NAMESPACE__', '__TRAIT__', 'abstract', 'and', 'array', 'as', 'bool', 'break', 'callable', 'case', 'catch', 'class', 'clone', 'const', 'continue', 'declare', 'default', 'die', 'do', 'echo', 'else', 'elseif', 'empty', 'enddeclare', 'endfor', 'endforeach', 'endif', 'endswitch', 'endwhile', 'eval', 'exit', 'extends', 'false', 'final', 'finally', 'float', 'for', 'foreach', 'function', 'global', 'goto', 'if', 'implements', 'include', 'include_once', 'instanceof', 'insteadof', 'int', 'interface', 'isset', 'iterable', 'list', 'match', 'mixed', 'namespace', 'never', 'new', 'null', 'object', 'or', 'print', 'private', 'protected', 'public', 'readonly', 'require', 'require_once', 'return', 'self', 'static', 'string', 'switch', 'throw', 'trait', 'true', 'try', 'unset', 'use', 'var', 'void', 'while', 'xor', 'yield'],
    lineComment: '//',
    blockCommentStart: '/*',
    blockCommentEnd: '*/',
    indentOnPaste: true,
  },
  {
    id: 'swift',
    name: 'Swift',
    extensions: ['.swift'],
    mimeTypes: ['text/x-swift'],
    keywords: ['as', 'async', 'await', 'break', 'case', 'catch', 'class', 'continue', 'default', 'defer', 'do', 'else', 'enum', 'extension', 'false', 'for', 'func', 'if', 'import', 'in', 'is', 'let', 'nil', 'return', 'self', 'static', 'struct', 'super', 'switch', 'true', 'try', 'typealias', 'var', 'where', 'while', 'repeat', 'inout', 'operator', 'precedencegroup', 'associatedtype', 'convenience', 'dynamic', 'final', 'lazy', 'optional', 'required', 'unowned', 'weak', 'guard', 'defer', 'fallthrough'],
    lineComment: '//',
    blockCommentStart: '/*',
    blockCommentEnd: '*/',
    indentOnPaste: true,
  },
  {
    id: 'kotlin',
    name: 'Kotlin',
    extensions: ['.kt'],
    mimeTypes: ['text/x-kotlin'],
    keywords: ['abstract', 'as', 'atomic', 'break', 'by', 'catch', 'class', 'companion', 'const', 'continue', 'constructor', 'do', 'else', 'enum', 'expect', 'external', 'false', 'final', 'finally', 'for', 'fun', 'if', 'import', 'in', 'infix', 'inline', 'inner', 'interface', 'internal', 'is', 'lateinit', 'return', 'sealed', 'super', 'this', 'throw', 'true', 'try', 'typealias', 'typeof', 'var', 'val', 'when', 'while', 'yield', 'annotation', 'data', 'delegate', 'field', 'file', 'param', 'property', 'setter'],
    lineComment: '//',
    blockCommentStart: '/*',
    blockCommentEnd: '*/',
    indentOnPaste: true,
  },
  {
    id: 'r',
    name: 'R',
    extensions: ['.r', '.R'],
    mimeTypes: ['text/x-r'],
    keywords: ['if', 'else', 'for', 'while', 'repeat', 'in', 'function', 'return', 'try', 'tryCatch', 'next', 'break', 'TRUE', 'FALSE', 'NULL', 'NaN', 'NA', 'NA_integer_', 'NA_real_', 'NA_character_', 'NA_complex_', 'Inf', 'define', 'library', 'require', 'source', 'attach', 'detach', 'options', 'cat', 'print', 'paste', 'sapply', 'lapply', 'vapply', 'tapply', 'aggregate', 'merge', 'cbind', 'rbind'],
    lineComment: '#',
    blockCommentStart: NULL,
    blockCommentEnd: NULL,
    indentOnPaste: true,
  },
  {
    id: 'scala',
    name: 'Scala',
    extensions: ['.scala'],
    mimeTypes: ['text/x-scala'],
    keywords: ['abstract', 'case', 'catch', 'class', 'def', 'do', 'else', 'extends', 'false', 'final', 'finally', 'for', 'forSome', 'if', 'implicit', 'import', 'lazy', 'match', 'new', 'null', 'object', 'override', 'package', 'private', 'protected', 'return', 'sealed', 'super', 'this', 'throw', 'trait', 'true', 'try', 'type', 'val', 'var', 'while', 'with', 'yield', 'Any', 'App', 'Boolean', 'Byte', 'Char', 'Double', 'Float', 'Int', 'Long', 'Nothing', 'Null', 'Option', 'Short', 'String', 'Try', 'Unit'],
    lineComment: '//',
    blockCommentStart: '/*',
    blockCommentEnd: '*/',
    indentOnPaste: true,
  },
  {
    id: 'bash',
    name: 'Shell/Bash',
    extensions: ['.sh', '.bash', '.zsh', '.ksh'],
    mimeTypes: ['text/x-sh'],
    keywords: ['case', 'do', 'done', 'elif', 'else', 'esac', 'fi', 'for', 'function', 'if', 'in', 'select', 'then', 'until', 'while', 'time', 'declare', 'export', 'local', 'readonly', 'return', 'set', 'shift', 'source', 'trap', 'unset', 'alias', 'bind', 'break', 'continue', 'cd', 'echo', 'eval', 'exec', 'exit', 'getopts', 'hash', 'local', 'readonly', 'return', 'set', 'shift', 'test', 'typeset', 'ulimit', 'unalias'],
    lineComment: '#',
    blockCommentStart: null,
    blockCommentEnd: null,
    indentOnPaste: false,
  },
  {
    id: 'sql',
    name: 'SQL',
    extensions: ['.sql'],
    mimeTypes: ['text/x-sql', 'application/sql'],
    keywords: ['ABORT', 'ACTION', 'ADD', 'AFTER', 'ALL', 'ALTER', 'AND', 'AS', 'ASC', 'AUTO_INCREMENT', 'BEGIN', 'BETWEEN', 'BIGINT', 'BINARY', 'BIT', 'BLOB', 'BOOL', 'BOOLEAN', 'BOTH', 'BY', 'CASCADE', 'CASE', 'CHAR', 'CHECK', 'COLLATE', 'COLUMN', 'COMMIT', 'CONDITION', 'CONSTRAINT', 'CREATE', 'CROSS', 'CURRENT_DATE', 'CURRENT_TIME', 'CURRENT_TIMESTAMP', 'DATABASE', 'DATE', 'DATETIME', 'DECIMAL', 'DECLARE', 'DEFAULT', 'DELETE', 'DESC', 'DESCRIBE', 'DISTINCT', 'DO', 'DROP', 'ELSE', 'END', 'ENUM', 'ESCAPE', 'EXCEPT', 'EXISTS', 'EXPLAIN', 'FALSE', 'FETCH', 'FLOAT', 'FOREIGN', 'FROM', 'FULL', 'FUNCTION', 'GLOBAL', 'GRANT', 'GROUP', 'HAVING', 'IF', 'IGNORE', 'IN', 'INDEX', 'INNER', 'INSERT', 'INT', 'INTEGER', 'INTERSECT', 'INTERVAL', 'INTO', 'IS', 'JOIN', 'KEY', 'LATERAL', 'LEFT', 'LIKE', 'LIMIT', 'LOCK', 'LONG', 'LONGBLOB', 'LONGTEXT', 'MATCH', 'MEDIUMINT', 'MEDIUMTEXT', 'MODIFY', 'NATURAL', 'NOT', 'NULL', 'NUMERIC', 'ON', 'OPTIMIZE', 'OR', 'ORDER', 'OUTER', 'OUTPUT', 'OVER', 'PARTITION', 'PRECISION', 'PRIMARY', 'PROCEDURE', 'RANGE', 'READ', 'REAL', 'REFERENCES', 'REGEXP', 'RENAME', 'REPEAT', 'REPLACE', 'RESTRICT', 'RETURN', 'RETURNS', 'REVOKE', 'RIGHT', 'ROLLBACK', 'ROW', 'ROWS', 'SELECT', 'SESSION', 'SET', 'SHOW', 'SMALLINT', 'SOME', 'START', 'TABLE', 'TEXT', 'THEN', 'TIME', 'TIMESTAMP', 'TINYINT', 'TO', 'TRIGGER', 'TRUE', 'TRUNCATE', 'UNION', 'UNIQUE', 'UNSIGNED', 'UPDATE', 'USE', 'USING', 'VALUE', 'VALUES', 'VARCHAR', 'VIEW', 'WHEN', 'WHERE', 'WHILE', 'WINDOW', 'WITH', 'WRITE', 'YEAR', 'ZEROFILL', 'EXISTS', 'CASE', 'COALESCE', 'NULLIF', 'IFNULL', 'CAST', 'CONVERT', 'HAVING', 'GROUP', 'ORDER', 'LIMIT', 'OFFSET', 'FETCH', 'TOP', 'OVER', 'PARTITION', 'WINDOW'],
    lineComment: '--',
    blockCommentStart: '/*',
    blockCommentEnd: '*/',
    indentOnPaste: true,
  },
  {
    id: 'json',
    name: 'JSON',
    extensions: ['.json'],
    mimeTypes: ['application/json'],
    keywords: ['true', 'false', 'null'],
    lineComment: null,
    blockCommentStart: null,
    blockCommentEnd: null,
    indentOnPaste: false,
  },
  {
    id: 'xml',
    name: 'XML',
    extensions: ['.xml'],
    mimeTypes: ['text/xml', 'application/xml'],
    keywords: ['xml', 'version', 'encoding', 'standalone', 'element', 'attribute', 'namespace', 'schema', 'xslt', 'xsl', 'xsi', 'xmlns', 'CDATA', 'DOCTYPE', 'processing-instruction', 'comment'],
    lineComment: null,
    blockCommentStart: '<!--',
    blockCommentEnd: '-->',
    indentOnPaste: true,
  },
  {
    id: 'html',
    name: 'HTML/CSS',
    extensions: ['.html', '.htm', '.css', '.scss', '.less', '.sass'],
    mimeTypes: ['text/html', 'text/css', 'text/x-scss', 'text/x-less'],
    keywords: ['html', 'head', 'body', 'div', 'span', 'class', 'id', 'style', 'link', 'meta', 'title', 'script', 'noscript', 'section', 'article', 'header', 'footer', 'nav', 'aside', 'main', 'figure', 'figcaption', 'table', 'tr', 'td', 'th', 'form', 'input', 'button', 'select', 'option', 'textarea', 'label', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'p', 'a', 'img', 'video', 'audio', 'source', 'canvas', 'svg', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'color', 'display', 'flex', 'grid', 'margin', 'padding', 'border', 'width', 'height', 'font', 'background', 'position', 'absolute', 'relative', 'fixed', 'z-index', 'overflow', 'float', 'clear', 'align', 'justify', 'transition', 'animation', 'transform', 'opacity', 'cursor', 'outline', 'box-shadow', 'text-align', 'line-height', 'font-size', 'font-weight'],
    lineComment: '<!--',
    blockCommentStart: '<!--',
    blockCommentEnd: '-->',
    indentOnPaste: true,
  },
  {
    id: 'yaml',
    name: 'YAML',
    extensions: ['.yaml', '.yml'],
    mimeTypes: ['text/x-yaml'],
    keywords: ['null', '~', 'true', 'false', 'yes', 'no', 'on', 'off', 'and', 'or', 'not', 'if', 'else', 'for', 'while', 'return', 'def', 'class', 'import', 'from', 'as', 'with', 'yield', 'async', 'await'],
    lineComment: '#',
    blockCommentStart: null,
    blockCommentEnd: null,
    indentOnPaste: true,
  },
  {
    id: 'toml',
    name: 'TOML',
    extensions: ['.toml'],
    mimeTypes: ['text/x-toml'],
    keywords: ['true', 'false', 'null', 'and', 'or', 'not', 'in', 'is', 'def', 'class', 'return', 'import', 'from', 'as', 'async', 'await', 'yield'],
    lineComment: '#',
    blockCommentStart: null,
    blockCommentEnd: null,
    indentOnPaste: false,
  },
  {
    id: 'markdown',
    name: 'Markdown',
    extensions: ['.md', '.mdx', '.markdown'],
    mimeTypes: ['text/markdown'],
    keywords: ['heading', 'bold', 'italic', 'code', 'link', 'image', 'list', 'table', 'blockquote', 'horizontal', 'line', 'break', 'html', 'inline', 'math', 'latex', 'toc', 'toc'],
    lineComment: null,
    blockCommentStart: null,
    blockCommentEnd: null,
    indentOnPaste: false,
  },
  {
    id: 'latex',
    name: 'LaTeX',
    extensions: ['.tex', '.latex'],
    mimeTypes: ['text/x-latex'],
    keywords: ['documentclass', 'usepackage', 'begin', 'end', 'section', 'subsection', 'subsubsection', 'chapter', 'part', 'article', 'figure', 'table', 'itemize', 'enumerate', 'align', 'equation', 'item', 'cite', 'ref', 'label', 'caption', 'include', 'input', 'newcommand', 'renewcommand', 'edef', 'documentclass', 'title', 'author', 'date', 'maketitle', 'abstract', 'tableofcontents', 'listoffigures', 'listoftables', 'bibliography', 'addbibresource', 'printbibliography', 'hyperref', 'graphicspath', 'graphicx', 'includegraphics', 'resizebox', 'textwidth', 'textheight', 'margin', 'geometry', 'setlength', 'addtolength', 'newlength', 'length'],
    lineComment: '%',
    blockCommentStart: '/*',
    blockCommentEnd: '*/',
    indentOnPaste: true,
  },
  {
    id: 'csv',
    name: 'CSV',
    extensions: ['.csv'],
    mimeTypes: ['text/csv'],
    keywords: [],
    lineComment: null,
    blockCommentStart: null,
    blockCommentEnd: null,
    indentOnPaste: false,
  },
  {
    id: 'dockerfile',
    name: 'Dockerfile',
    extensions: ['.dockerfile', 'Dockerfile'],
    mimeTypes: ['text/x-dockerfile'],
    keywords: ['FROM', 'RUN', 'COPY', 'ADD', 'CMD', 'ENTRYPOINT', 'WORKDIR', 'ENV', 'EXPOSE', 'VOLUME', 'USER', 'ARG', 'LABEL', 'MAINTAINER', 'STOPSIGNAL', 'HEALTHCHECK', 'SHELL', 'ONBUILD', 'MULTI', 'STAGE', 'BUILD', 'TARGETPLATFORM', 'TARGETOS', 'TARGETARCH', 'TARGETVARIANT', 'DOCKERFILE', 'INCLUDE', 'HEREDOC', 'RUN', 'ENV', 'ARG', 'LABEL', 'EXPOSE', 'VOLUME', 'USER', 'WORKDIR', 'COPY', 'ADD', 'FROM', 'ENTRYPOINT', 'CMD', 'STOPSIGNAL', 'HEALTHCHECK', 'SHELL', 'ONBUILD'],
    lineComment: '#',
    blockCommentStart: null,
    blockCommentEnd: null,
    indentOnPaste: false,
  },
  {
    id: 'graphql',
    name: 'GraphQL',
    extensions: ['.graphql', '.gql'],
    mimeTypes: ['text/x-graphql'],
    keywords: ['query', 'mutation', 'subscription', 'fragment', 'schema', 'type', 'input', 'interface', 'enum', 'union', 'scalar', 'directive', 'implements', 'extends', 'key', 'external', 'requires', 'provides', 'link', 'context', 'override', 'optional', 'repeated'],
    lineComment: '#',
    blockCommentStart: '"',
    blockCommentEnd: '"',
    indentOnPaste: false,
  },
  {
    id: 'lua',
    name: 'Lua',
    extensions: ['.lua'],
    mimeTypes: ['text/x-lua'],
    keywords: ['and', 'break', 'do', 'else', 'elseif', 'end', 'false', 'for', 'function', 'goto', 'if', 'in', 'local', 'nil', 'not', 'or', 'repeat', 'return', 'then', 'true', 'until', 'while', 'and', 'break', 'do', 'else', 'elseif', 'end', 'false', 'for', 'function', 'goto', 'if', 'in', 'local', 'nil', 'not', 'or', 'repeat', 'return', 'then', 'true', 'until', 'while'],
    lineComment: '--',
    blockCommentStart: '--[',
    blockCommentEnd: ']',
    indentOnPaste: true,
  },
  {
    id: 'perl',
    name: 'Perl',
    extensions: ['.pl', '.pm', '.t'],
    mimeTypes: ['text/x-perl'],
    keywords: ['use', 'require', 'package', 'sub', 'our', 'my', 'local', 'global', 'no', 'strict', 'warnings', 'BEGIN', 'END', 'CHECK', 'INIT', 'DESTROY', 'AUTOLOAD', 'isa', 'can', 'DOES', 'bless', 'ref', 'tie', 'untie', 'wantarray', '__FILE__', '__LINE__', '__PACKAGE__', '__SUB__', '__DATA__', '__END__'],
    lineComment: '#',
    blockCommentStart: '=head',
    blockCommentEnd: '=cut',
    indentOnPaste: false,
  },
  {
    id: 'haskell',
    name: 'Haskell',
    extensions: ['.hs', '.lhs'],
    mimeTypes: ['text/x-haskell'],
    keywords: ['case', 'class', 'data', 'default', 'deriving', 'do', 'else', 'family', 'if', 'in', 'infix', 'infixl', 'infixr', 'instance', 'let', 'module', 'newtype', 'of', 'proc', 'qualified', 'rec', 'then', 'type', 'where', 'lambda', 'hiding', 'as', 'pattern', 'record', 'forall', 'mdo', 'rec', 'proc', 'arrow', 'else', 'qualified', 'safe', 'trustworthy', 'unsafe'],
    lineComment: '--',
    blockCommentStart: '{-',
    blockCommentEnd: '-}',
    indentOnPaste: true,
  },
  {
    id: 'elixir',
    name: 'Elixir',
    extensions: ['.ex', '.exs', '.eex', '.leex', '.sface'],
    mimeTypes: ['text/x-elixir'],
    keywords: ['alias', 'and', 'break', 'case', 'cond', 'continue', 'def', 'defp', 'defmacro', 'defmodule', 'defprotocol', 'defimpl', 'do', 'else', 'end', 'fn', 'for', 'if', 'import', 'in', 'not', 'or', 'raise', 'quote', 'receive', 'require', 'rescue', 'return', 'super', 'throw', 'try', 'unless', 'use', 'when', 'with', '__MODULE__', '__ENV__', '__CALLER__', '__DIR__', '__ENV__'],
    lineComment: '#',
    blockCommentStart: '/*',
    blockCommentEnd: '*/',
    indentOnPaste: true,
  },
  {
    id: 'nim',
    name: 'Nim',
    extensions: ['.nim', '.nims', '.nimble'],
    mimeTypes: ['text/x-nim'],
    keywords: ['addr', 'and', 'as', 'asm', 'atomic', 'block', 'break', 'case', 'cast', 'concept', 'const', 'continue', 'converter', 'copy', 'core', 'create', 'default', 'delete', 'discard', 'distinct', 'div', 'do', 'elif', 'else', 'end', 'enum', 'except', 'export', 'finally', 'for', 'from', 'func', 'generic', 'if', 'import', 'in', 'include', 'interface', 'is', 'isnot', 'iterator', 'let', 'macro', 'method', 'mixin', 'mod', 'nil', 'not', 'notin', 'object', 'of', 'or', 'out', 'proc', 'ptr', 'raise', 'ref', 'return', 'shl', 'shr', 'static', 'stdout', 'stdin', 'stderr', 'stdin', 'when', 'while', 'xor', 'yield'],
    lineComment: '#',
    blockCommentStart: '/*',
    blockCommentEnd: '*/',
    indentOnPaste: true,
  },
];

export function getLanguageFromExtension(ext) {
  if (!ext) return null;
  if (ext.charAt(0) !== '.') ext = '.' + ext;
  var lower = ext.toLowerCase();
  for (var i = 0; i < LANGUAGES.length; i++) {
    var lang = LANGUAGES[i];
    for (var j = 0; j < lang.extensions.length; j++) {
      if (lang.extensions[j].toLowerCase() === lower) {
        return lang;
      }
    }
  }
  return null;
}

export function getLanguageFromFilename(filename) {
  if (!filename) return null;
  var parts = filename.split('.');
  if (parts.length < 2) return null;
  var ext = '.' + parts[parts.length - 1].toLowerCase();
  var specialNames = {
    'dockerfile': 'dockerfile',
    'makefile': 'makefile',
  };
  var baseName = parts[0].toLowerCase();
  if (specialNames[baseName]) {
    var langId = specialNames[baseName];
    for (var i = 0; i < LANGUAGES.length; i++) {
      if (LANGUAGES[i].id === langId) return LANGUAGES[i];
    }
    return null;
  }
  return getLanguageFromExtension(ext);
}

export function detectLanguage(text, filename) {
  var byName = filename ? getLanguageFromFilename(filename) : null;
  if (byName) return byName;

  var lines = (text || '').split('\n').slice(0, 50);
  var nonEmpty = 0;
  var hashComment = 0;
  var doubleSlash = 0;
  var curlyCount = 0;
  var parenCount = 0;
  var indentCount = 0;
  var docComment = 0;

  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].trim();
    if (!line) continue;
    nonEmpty++;
    if (line.charAt(0) === '#') hashComment++;
    if (line.charAt(0) === '/' && line.charAt(1) === '/') doubleSlash++;
    if (line.indexOf('{') !== -1) curlyCount++;
    if (line.indexOf('(') !== -1) parenCount++;
    if (/^\s+/.test(line) && line.trim().length > 0) indentCount++;
    if (line.indexOf('///') === 0 || line.indexOf('/**') === 0) docComment++;
  }

  if (hashComment > nonEmpty * 0.3) return 'python';
  if (doubleSlash > nonEmpty * 0.3) return 'javascript';
  if (docComment > nonEmpty * 0.3 && curlyCount > 5) return 'typescript';
  if (parenCount > 5 && curlyCount > 5) return 'cpp';
  if (indentCount > nonEmpty * 0.5 && hashComment === 0 && doubleSlash === 0) {
    if (curlyCount > 3) return 'java';
    if (parenCount > 3) return 'python';
  }

  return 'plaintext';
}

export default LANGUAGES;
