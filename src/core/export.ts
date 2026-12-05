// 浏览器端导出工具：文本下载、SVG → PNG 光栅化。
export function downloadText(filename: string, text: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadDataUrl(filename: string, dataUrl: string) {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** 将 SVG 字符串按 scale 倍光栅化为 PNG dataURL（SVG 需含 width/height 与 xmlns） */
export function svgToPngDataUrl(svg: string, scale = 2): Promise<string> {
  return new Promise((resolve, reject) => {
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const w = (img.width || 1680) * scale;
        const h = (img.height || 1180) * scale;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#f7f4ea';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/png'));
      } catch (e) {
        URL.revokeObjectURL(url);
        reject(e);
      }
    };
    img.onerror = (e) => {
      URL.revokeObjectURL(url);
      reject(new Error('SVG 光栅化失败'));
    };
    img.src = url;
  });
}

/** 简易 Markdown → HTML（支持标题、表格、列表、粗体、引用、分隔线、行内代码） */
export function markdownToHtml(md: string): string {
  const escHtml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = (s: string) =>
    escHtml(s)
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');
  const lines = md.split('\n');
  const html: string[] = [];
  let i = 0;
  let inList = false;
  let inTable = false;
  const closeList = () => { if (inList) { html.push('</ul>'); inList = false; } };
  const closeTable = () => { if (inTable) { html.push('</tbody></table>'); inTable = false; } };
  while (i < lines.length) {
    const line = lines[i];
    if (/^\|.*\|\s*$/.test(line)) {
      const rows: string[] = [];
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) {
        rows.push(lines[i]);
        i++;
      }
      closeList();
      if (!inTable) { html.push('<table>'); inTable = true; }
      const parse = (r: string) => r.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const header = parse(rows[0]);
      html.push('<thead><tr>' + header.map((c) => `<th>${inline(c)}</th>`).join('') + '</tr></thead><tbody>');
      for (let r = 2; r < rows.length; r++) {
        const cells = parse(rows[r]);
        html.push('<tr>' + cells.map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>');
      }
      continue;
    }
    closeTable();
    if (line.startsWith('### ')) { closeList(); html.push(`<h3>${inline(line.slice(4))}</h3>`); }
    else if (line.startsWith('## ')) { closeList(); html.push(`<h2>${inline(line.slice(3))}</h2>`); }
    else if (line.startsWith('# ')) { closeList(); html.push(`<h1>${inline(line.slice(2))}</h1>`); }
    else if (line.startsWith('> ')) { closeList(); html.push(`<blockquote>${inline(line.slice(2))}</blockquote>`); }
    else if (line.startsWith('---')) { closeList(); html.push('<hr/>'); }
    else if (/^\s*[-*] /.test(line)) {
      if (!inList) { html.push('<ul>'); inList = true; }
      html.push(`<li>${inline(line.replace(/^\s*[-*] /, ''))}</li>`);
    }
    else if (/^\d+\. /.test(line)) {
      if (!inList) { html.push('<ol>'); inList = true; }
      html.push(`<li>${inline(line.replace(/^\d+\. /, ''))}</li>`);
    }
    else if (line.trim() === '') { closeList(); }
    else { closeList(); html.push(`<p>${inline(line)}</p>`); }
    i++;
  }
  closeList();
  closeTable();
  return html.join('\n');
}
