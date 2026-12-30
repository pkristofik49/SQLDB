export const fontStyles = ['normal', 'bold', 'italic', 'boldItalic'];

export function fontFace(style) {
  const bold = style === 'bold' || style === 'boldItalic';
  const italic = style === 'italic' || style === 'boldItalic';
  return {
    fontWeight: bold ? 700 : 400,
    fontStyle: italic ? 'italic' : 'normal',
  };
}
