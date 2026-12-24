"""Private, offline selection sheet. All WeRead access and writes stay in the CLI."""
from datetime import datetime
from html import escape
from pathlib import Path
import shlex


def write_selection(destination: Path, plan, timestamp):
    date = datetime.fromtimestamp(timestamp).strftime("%Y-%m-%d %H:%M")
    groups = []
    for group in plan:
        if not group["items"]:
            continue
        unresolved = group["status"] == "待核對"
        header = (f'<h2>{escape(group["title"])}</h2><p>{escape(group["author"])} · '
                  f'{escape(group["status"])} · {len(group["items"])} 則</p>')
        if unresolved:
            remote = escape(group["remote"])
            header += f"<p>版本待核對。以 --match {remote}=本機書籍ID 重新預覽後再選取。</p>"
        else:
            header += '<button type="button">選取本書新增項目</button>'
        rows = []
        for row in group["items"]:
            edited = row.get("change") == "edited"
            label = ("修訂" if edited else "新增") + ("劃線" if row["type"] == "highlight" else "想法或點評")
            attrs = (' disabled' if unresolved else '') + (' data-edited' if edited else '')
            arg = escape(shlex.quote(row["id"]))
            quote = f'<blockquote>{escape(row["quote"])}</blockquote>' if row.get("quote") else ""
            rows.append(f'<label><input type="checkbox" value="{arg}"{attrs}>'
                        f'<strong>{label} · {escape(row["chapter"])}</strong>{quote}'
                        f'<span>{escape(row["text"])}</span></label>')
        groups.append('<article>' + header + ''.join(rows) + '</article>')
    template = """<!doctype html><html lang="zh-Hant"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>微信讀書增量預覽</title>
<style>
body{max-width:48rem;margin:2rem auto;padding:0 1rem;background:#fbfaf7;color:#242923;font:1rem/1.7 system-ui}
a{color:#365744}article,label,aside{display:block;background:#fffefa;padding:1rem;border:1px solid #e1e0d8;border-radius:.5rem;margin:.7rem 0}
label{cursor:pointer;overflow-wrap:anywhere}label:has(:checked){background:#e9eee5}label span,blockquote{display:block;white-space:pre-wrap}
button{cursor:pointer;font:inherit;padding:.3rem .7rem;color:white;background:#365744;border:0;border-radius:.4rem}
textarea{box-sizing:border-box;width:100%}aside{position:sticky;top:0;background:#e9eee5}blockquote{margin:.5rem;color:#5e655b}
</style><main><a href="index.html#saved">返回我的複習</a><h1>微信讀書增量預覽</h1>
<p>比對時間 %DATE% · 僅供本機核對。勾選後複製指令，在專案目錄執行才會匯入。修訂須逐條勾選，舊版會保存在本機。</p>
<aside><strong id="count" role="status">已選 0 則</strong> <button id="select">選取指令</button>
<textarea aria-label="匯入指令" readonly rows="2"></textarea></aside>
%ROWS%</main><script>
const output=document.querySelector('textarea');
function refresh(){
 const items=[...document.querySelectorAll('input:checked:not(:disabled)')];
 document.querySelector('#count').textContent='已選 '+items.length+' 則';
 output.value=items.length?'python3 -B sync_weread.py import'+items.map(x=>' --item '+x.value).join(''):'';
}
document.addEventListener('change',refresh);
document.querySelector('#select').onclick=()=>{output.focus();output.select()};
for(const button of document.querySelectorAll('article button')){
 button.onclick=()=>{
  const inputs=[...button.closest('article').querySelectorAll('input:not([data-edited])')];
  const check=inputs.some(x=>!x.checked);
  for(const item of inputs)item.checked=check;
  button.textContent=check?'取消本書新增項目':'選取本書新增項目';
  refresh();
 };
}
refresh();
</script></html>"""
    html = template.replace("%DATE%", date).replace("%ROWS%", "".join(groups) or "<p>沒有待匯入項目。</p>")
    temp = destination.with_suffix(".tmp")
    temp.write_text(html, encoding="utf-8")
    temp.chmod(0o600)
    temp.replace(destination)
