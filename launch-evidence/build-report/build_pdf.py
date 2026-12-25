"""Builds the final PDF: generate.py → Chrome print → read each section's page → write the
page numbers into the contents (toc_pages.json) → generate and print again.

    python build-report/build_pdf.py

Needs Google Chrome (or set CHROME) and PyMuPDF (pip install pymupdf)."""
import json, os, subprocess, sys, tempfile
import pymupdf

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CHROME = os.environ.get('CHROME', r'C:\Program Files\Google\Chrome\Application\chrome.exe')
HTML = os.path.join(ROOT, 'report.html')
PDF = os.path.join(ROOT, 'GoalStream_Launch_Evidence_Report.pdf')
TOC_JSON = os.path.join(HERE, 'toc_pages.json')
sys.path.insert(0, HERE)


def generate():
    subprocess.run([sys.executable, os.path.join(HERE, 'generate.py')], check=True)


def print_pdf():
    profile = tempfile.mkdtemp(prefix='gs-chrome-')
    subprocess.run([CHROME, '--headless=new', '--disable-gpu', '--no-first-run', f'--user-data-dir={profile}',
                    '--no-pdf-header-footer', '--virtual-time-budget=10000', f'--print-to-pdf={PDF}',
                    'file:///' + HTML.replace('\\', '/')], check=True, capture_output=True)


def section_pages():
    """Page (1-based, as printed in the footer) where each numbered section heading starts."""
    import re
    src = open(os.path.join(HERE, 'generate.py'), encoding='utf-8').read()
    toc = re.findall(r"\('(\d+)', '([^']+)'\)", src[src.index('TOC = ['):src.index('try:', src.index('TOC = ['))])
    pages = {}
    doc = pymupdf.open(PDF)
    for i, page in enumerate(doc):
        if i < 2:                      # cover and contents
            continue
        text = ' '.join(page.get_text().split())
        for no, title in toc:
            if no not in pages and f'{no}. {title}' in text:
                pages[no] = i + 1
    return pages, doc.page_count


def main():
    if os.path.exists(TOC_JSON):
        os.remove(TOC_JSON)
    for attempt in range(3):
        generate()
        print_pdf()
        pages, total = section_pages()
        old = json.load(open(TOC_JSON)) if os.path.exists(TOC_JSON) else None
        if pages == old:
            break
        json.dump(pages, open(TOC_JSON, 'w'), indent=1)
    missing = [str(n) for n in range(1, 12) if str(n) not in pages]
    print(f'{PDF}: {total} pages; contents {pages}' + (f'; MISSING {missing}' if missing else ''))


if __name__ == '__main__':
    main()
