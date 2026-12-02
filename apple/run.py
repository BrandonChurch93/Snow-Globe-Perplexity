# run.py   Joins the films of each folder that is there, reads each with ./read, compares the pictures with the
# reference lists (md5 of nv12 from ffmpeg's usual decode on the cloud machine) and writes the verdicts.
import json, os, subprocess, glob
sets = [('films-565', 'as first joined'), ('films-568-mended', 'mended')]
files = ['snow-globe.mp4', 'snow-globe-with-prompt.mp4', 'card-loop.mp4', 'card-loop-web.mp4']
save = {'snow-globe.mp4': '0,300,1700,3000,4176,4607', 'snow-globe-with-prompt.mp4': '0,400,738,2438,5345', 'card-loop.mp4': '0,100,239', 'card-loop-web.mp4': '0'}
os.makedirs('result', exist_ok=True)
rows = []; summary = {}
for folder, label in sets:
    d = os.path.join('films', 'out', 'work', folder)
    if not os.path.isdir(d): rows.append('%s (%s): NOT THERE' % (folder, label)); continue
    for f in files:
        p = os.path.join(d, f)
        parts = sorted(glob.glob(p + '.part-*'))
        if parts:
            with open(p, 'wb') as o:
                for q in parts: o.write(open(q, 'rb').read())
        if not os.path.exists(p): rows.append('%s %s: NOT THERE' % (folder, f)); continue
        sha = subprocess.run(['shasum', '-a', '256', p], capture_output=True, text=True).stdout.split()[0]
        pics = os.path.join('result', folder, f + '.pictures'); os.makedirs(pics, exist_ok=True)
        lst = os.path.join('result', folder, f + '.apple.md5')
        r = subprocess.run(['./read', p, lst, pics, save[f]], capture_output=True, text=True)
        got = [l.split()[1] for l in open(lst)] if os.path.exists(lst) else []
        ref = [l.split(',')[-1].strip() for l in open(os.path.join('apple', 'ref', f + '.nv12.md5')) if l.strip() and not l.startswith('#')]
        wrong = [k for k in range(len(ref)) if k >= len(got) or got[k] != ref[k]]
        s = {'bytes': os.path.getsize(p), 'sha256': sha, 'reference pictures': len(ref), 'pictures read': len(got), 'not equal or missing': len(wrong), 'first not equal': wrong[0] if wrong else None, 'last not equal': wrong[-1] if wrong else None, 'reader said': (r.stdout.strip() + ' ' + r.stderr.strip())[:400], 'exit': r.returncode}
        summary[folder + '/' + f] = s
        rows.append('%s (%s) %s: %s, sha256 %s, %d pictures read of %d, %d not equal or missing%s | %s' % (folder, label, f, 'EQUAL' if not wrong and len(got) == len(ref) else 'NOT EQUAL', sha, len(got), len(ref), len(wrong), (' (first %d, last %d)' % (wrong[0], wrong[-1])) if wrong else '', s['reader said']))
        print(rows[-1], flush=True)
open('result/verdict.txt', 'w').write('\n'.join(rows) + '\n')
json.dump(summary, open('result/summary.json', 'w'), indent=1)
if os.environ.get('GITHUB_STEP_SUMMARY'):
    open(os.environ['GITHUB_STEP_SUMMARY'], 'a').write('\n'.join('- ' + r for r in rows) + '\n')
