import { aiDocumentFormats } from '@blocknote/xl-ai/server';

export const editorPrompt =
  aiDocumentFormats.html.systemPrompt +
  String.raw`
When writing LaTeX in the document with applyDocumentOperations, use MathML HTML with a LaTeX source annotation. For example:
<math display="inline"><semantics><mrow/><annotation encoding="application/x-tex">O(n \log n)</annotation></semantics></math>
Use display="inline" inside paragraphs, lists, and table cells. Use display="block" as a standalone block for display equations. Put the LaTeX source in the annotation without dollar delimiters and HTML-escape &, <, and > there. Do not use Markdown math delimiters or code blocks for formulas in document operations.
`;
