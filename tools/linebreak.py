# 横に長い日本語を、読みやすい所で改行する試作（pip install budoux）
# 本番は TypeScript で書き直す（npm の budoux が同じ辞書を持つ）。文字は1つも変えない。
# 本人の文章1つで試して、本人が改行した11か所のうち10か所と一致。ほかの文では「た＋名詞」で誤って切ることがある。
import re, budoux

P = budoux.load_default_japanese_parser()
IDEAL, MAX = 22, 32
END = re.compile(r'(かも|かな|だよね|よね|ちゃうね|だね|だろう|っていう話|でいい|感じ|しれない|書かない|する|です|ます|だ|た)$')
MID = re.compile(r'(けど|けれど|から|ので|なくても|ても|って|のは|たら|し|うーん)$')
HEAD = re.compile(r'^(うーん|でも|ただ|だから|そして|あくまで|どうだろう|つまり|そういえば|そういうのは|まあ|あと|それで|じゃあ)')
WORDS = r'うーん|どうだろう|でも(?=[^、。])|ただ(?=[^のでい])|だから|そして|あくまで|つまり|そういえば|そういうのは|じゃあ'

def pieces(t):
    """文節の境に、「けど|でも」のような切れ目を足す"""
    cut, n = {0, len(t)}, 0
    for w in P.parse(t):
        n += len(w)
        cut.add(n)
    for m in re.finditer(WORDS, t):
        if m.group() == 'でも' and not re.search(r'(けど|けれど|うーん|ね|よ|かな|かも|だ|た|い|る)$', t[:m.start()]): continue
        cut.add(m.start())
    for m in re.finditer(r'けど|けれど|っていう話|だよね|ちゃうね|かも(?!し)|うーん|だろう|[。？、]', t): cut.add(m.end())
    for m in re.finditer(r'(?<=っ)て(?=いう)|(?<=って)(?=いう)', t): cut -= {m.start(), m.end()}
    c = sorted(cut)
    return [t[a:b] for a, b in zip(c, c[1:])]

def score(a, b):
    s = 0
    if END.search(a): s += 5
    if MID.search(a): s += 4
    if HEAD.search(b): s += 6
    if b.startswith(('っていう', 'という', '思っ')): s -= 8
    if a[-1] in '。？': s += 8
    elif a[-1] == '、': s += 4
    return s

def wrap(t):
    c = pieces(t)
    n = len(c)
    best = [(0, 0)] + [(-1e9, 0)] * n
    for j in range(1, n + 1):
        for i in range(j - 1, -1, -1):
            a = ''.join(c[i:j])
            if len(a) > MAX and i < j - 1: break
            s = best[i][0] - ((len(a) - IDEAL) / 6) ** 2 - 1
            if j < n: s += score(a, ''.join(c[j:j + 3]))
            if s > best[j][0]: best[j] = (s, i)
    out, j = [], n
    while j:
        i = best[j][1]
        out.append(''.join(c[i:j]))
        j = i
    return out[::-1]

if __name__ == '__main__':
    for t in ['今日は朝から雨だったから洗濯はやめて部屋の片付けをしてたんだけど途中で昔のノートが出てきてつい読んじゃったなんか今と同じことで悩んでてちょっと笑ったでもあの頃のほうが書くのは早かった気がするうーんなんでだろう考えすぎなのかな',
              'そういえば昨日買ったコーヒーが思ったより苦くて、どうしようかなって思ってる。牛乳を入れればいいのかもしれないけど、それだと豆を選んだ意味がない気もするし。']:
        w = wrap(t)
        assert ''.join(w) == t
        print('\n'.join(w), end='\n\n')
