# -*- coding: utf-8 -*-
import io, os, re, json, collections, importlib.util

ROOT = r'E:\软考\软考系统分析师_应试知识图谱'
SRC_DIR = os.path.join(ROOT, 'data_src')
CARDS_MD = r'E:\软考\软考系统分析师_高频考点速记卡.md'
OUT_JS = os.path.join(ROOT, 'data.js')

# ---------- 1. Knowledge points ----------
points = []
for fn in ['points1.py', 'points2.py', 'points3.py', 'points4.py', 'points5.py']:
    spec = importlib.util.spec_from_file_location(fn[:-3], os.path.join(SRC_DIR, fn))
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    points.extend(mod.POINTS)
assert len(points) >= 90, len(points)
ids = [p['id'] for p in points]
assert len(ids) == len(set(ids))


def split_clauses(text):
    """Split authored prose into display bullets on sentence/semicolon boundaries."""
    raw = re.split(r'[。；;]', str(text).strip())
    return [x.strip(' ，,、') for x in raw if x.strip(' ，,、')]


def group_clauses(parts, max_items=6):
    """Keep reading order and compress long prose into at most max_items balanced bullets."""
    parts = [x for x in parts if x]
    if len(parts) <= max_items:
        return parts
    grouped = []
    n = len(parts)
    for i in range(max_items):
        start = i * n // max_items
        end = (i + 1) * n // max_items
        grouped.append('；'.join(parts[start:end]))
    return grouped


CORE_OVERRIDES = {
    'm1-06': [
        'RISC：指令少而简单、定长、寄存器多、寻址方式少、Load/Store 访存、强调流水线',
        'CISC：指令多且复杂、长度可变、支持内存操作数、多用微程序控制',
        '对比记忆：RISC 靠“简洁指令 + 流水线”换效率；CISC 靠复杂指令贴近高级语言；题目出现“指令功能尽可能强”说的是 CISC。',
    ],
    'm9-02': [
        '需求与架构：requirement 需求、functional / non-functional 功能/非功能、use case 用例、actor 参与者、architecture 架构、microservice 微服务、container 容器',
        '性能与可靠：middleware 中间件、throughput 吞吐量、latency 时延、availability 可用性、reliability 可靠性、fault tolerance 容错',
        '安全与审计：encryption 加密、authentication 认证、authorization 授权、digital signature 数字签名、audit 审计、backup / disaster recovery 备份/灾备',
        '测试与设计：regression testing 回归测试、boundary value 边界值、traceability 可追踪性、cohesion / coupling 内聚/耦合、scalability 可扩展性、maintainability 可维护性、decoupling 解耦',
        '一致性与流量：eventual consistency 最终一致性、idempotency 幂等性、rate limiting 限流',
        '数据与 AI：vector database 向量数据库、embedding 嵌入、hallucination 幻觉、knowledge graph 知识图谱、data lake 数据湖、observability 可观测性',
    ],
}

# Some prose fields were authored as single strings while the UI renders lists.
# Normalize here so every point has the same schema and none of the wording is lost.
for p in points:
    override = CORE_OVERRIDES.get(p['id'])
    if isinstance(p.get('core'), str):
        p['core'] = override if override else group_clauses(split_clauses(p['core']), 6)
    elif isinstance(p.get('core'), list):
        p['core'] = [str(x) for x in p['core'] if str(x).strip()]
    if isinstance(p.get('pitfalls'), str):
        p['pitfalls'] = group_clauses(split_clauses(p['pitfalls']), 8)
    elif isinstance(p.get('pitfalls'), list):
        expanded = []
        for item in p['pitfalls']:
            if not str(item).strip():
                continue
            parts = split_clauses(item)
            expanded.extend(parts if parts else [str(item).strip()])
        p['pitfalls'] = expanded
    if isinstance(p.get('mnemonic'), list):
        p['mnemonic'] = ' '.join(str(x) for x in p['mnemonic'] if str(x).strip())
    p['links'] = [str(x) for x in (p.get('links') or []) if str(x).strip()]
    p['tags'] = [str(x) for x in (p.get('tags') or []) if str(x).strip()]

for p in points:
    assert p['plain'] and p['analogy'] and p['core'] and p['pitfalls'] and p['exam'] and p['mnemonic'] and p['quiz']['options']
    assert isinstance(p['core'], list) and 3 <= len(p['core']) <= 6, (p['id'], len(p['core']))
    assert isinstance(p['pitfalls'], list) and p['pitfalls'], p['id']
    assert isinstance(p['mnemonic'], str), p['id']
    assert 0 <= p['quiz']['a'] < len(p['quiz']['options']), p['id']
    if p['level'] == 'P0':
        assert p.get('detail') and p.get('example') and p.get('compare'), p['id']
p0_count = sum(1 for p in points if p['level'] == 'P0')

# ---------- 2. Cards from Markdown ----------
modules = [
    dict(id='m1', title='计算机组成', short='硬件与体系结构', kicker='CPU、存储、I/O、可靠性的底层账本', description='从冯·诺依曼到 Cache、DMA、流水线与可靠性，先拿稳硬件基础分。', color='#1D5CFF', focus='Cache/DMA/流水线/可靠性', order=1),
    dict(id='m2', title='操作系统', short='进程、内存、文件', kicker='谁在用 CPU，谁在等资源', description='进程线程、PV 同步、死锁、分页分段、页面置换与文件管理。', color='#0E8F7A', focus='死锁/PV/页表/置换', order=2),
    dict(id='m3', title='数据库', short='模型、事务与分布式', kicker='把账算对，把并发管住', description='键与范式、关系代数、SQL 与事务、CAP/BASE、CQRS 与 Redis 一致性。', color='#7B4DFF', focus='范式/事务/CQRS/缓存', order=3),
    dict(id='m4', title='计算机网络', short='协议、地址与性能', kicker='数据怎么找到路、走得快', description='OSI/TCP-IP、子网计算、TCP/UDP、负载均衡、HTTP/HTTPS/REST。', color='#0B7FAB', focus='TCP/UDP/子网/容量', order=4),
    dict(id='m5', title='信息安全与知识产权', short='密码、防线、法律', kicker='守住机密、完整、可用与边界', description='加密、签名、PKI、访问控制、网络攻防、容灾与专利著作权。', color='#D9482B', focus='签名/PKI/攻防/期限', order=5),
    dict(id='m6', title='企业信息化与新技术', short='系统、规划、云与新技术', kicker='技术如何服务组织和决策', description='ERP/CRM/SCM、IRM、云计算、云原生、大数据、区块链、数字孪生。', color='#B17A00', focus='ERP/CRM/IRM/云原生', order=6),
    dict(id='m7', title='软件工程', short='过程、需求、架构、测试', kicker='最大得分盘，案例与论文的地基', description='开发模型、DFD、UML、架构评估、设计模式、测试与维护全覆盖。', color='#17643A', focus='DFD/UML/架构/测试', order=7),
    dict(id='m8', title='项目管理与数学', short='进度、成本、运筹', kicker='公式会写，单位不错', description='WBS、关键路径、EVM、NPV/回收期、期望/线性规划、MST/AHP。', color='#2C5D9E', focus='CPM/EVM/NPV', order=8),
    dict(id='m9', title='专业英语', short='56 词与五空题', kicker='固定 5 题，低投入保底分', description='56 个技术英语高频词、词根与考场五空题方法。', color='#7B4F9D', focus='DFD/架构/安全术语', order=9),
    dict(id='m10', title='2026 新增专题', short='AI、高并发、数据湖', kicker='2026 架构师真题迁移，2027 新语境', description='RAG/向量库/幻觉治理、高并发/Redis、CQRS/Lambda、数据湖、AIOps、云边端 AIoT。', color='#E8590C', focus='RAG/缓存/Redis/数据湖', order=10),
    dict(id='m11', title='案例实战', short='审题、模板、2026 案例', kicker='把知识换成采分点', description='通用答题结构、质量场景、Redis 超卖、AIoT、推荐与回调安全案例。', color='#364FC7', focus='结构/场景/Redis/AIoT', order=11),
    dict(id='m12', title='论文实战', short='八方向与万能骨架', kicker='120 分钟，写出一篇可信的项目论文', description='摘要/背景/主体/结尾写法、八方向迁移、评分红线与检查。', color='#A61E4D', focus='摘要/结构/新题迁移', order=12),
    dict(id='m13', title='考前速查', short='公式、易混、最后三天', kicker='进考场前翻这一页', description='公式总表、易混对比、考前三天策略与考场节奏。', color='#5C7C0A', focus='公式/易混/节奏', order=13),
]
module_ids = {m['id'] for m in modules}
assert all(p['module'] in module_ids for p in points)

raw_cards = io.open(CARDS_MD, encoding='utf-8').read()
card_group_to_module = {'M1':'m1','M2':'m2','M3':'m3','M4':'m4','M5':'m5','M6':'m6','M7':'m7','M8':'m8','M9':'m9','M10':'m13','M11':'m10'}
cards = []
group_titles = {}
current_group = None
for line in raw_cards.splitlines():
    mh = re.match(r'^## (M\d+)　(.+)$', line)
    if mh:
        current_group = mh.group(1); group_titles[current_group] = mh.group(2); continue
    if line.startswith('## '):
        current_group = None; continue
    if not current_group: continue
    mc = re.match(r'^\| (M\d+-\d+) \|', line)
    if not mc: continue
    cells = [c.strip() for c in line.strip().strip('|').split('|')]
    if len(cells) == 6:
        cid, q, fs, answer, trap, exam = cells
        lm = re.match(r'(P\d)\s*/\s*([^/]+)\s*/\s*(★+)', fs)
        level = lm.group(1) if lm else 'P1'
        score = lm.group(2).strip() if lm else fs
        stars = len(lm.group(3)) if lm else 2
    elif len(cells) == 3:
        cid, q, answer = cells
        level, score, stars, trap, exam = 'P2', '速查', 1, '四页纸速查清单，考前高频翻阅', '考前速查/4页纸'
    else:
        raise RuntimeError('Unexpected card row: ' + line[:120] + ' len=' + str(len(cells)))
    cards.append(dict(id=cid, group=current_group, groupTitle=group_titles.get(current_group, current_group), module=card_group_to_module[current_group], question=q, level=level, score=score, difficulty=stars, answer=answer, trap=trap, exam=exam))
assert len(cards) == 131, len(cards)

# ---------- 3. English vocabulary (50 words) parsed from M9 table ----------
vocab = []
sec_m9 = raw_cards.split('## M9', 1)[1].split('## M10', 1)[0]
for line in sec_m9.splitlines():
    if not line.startswith('|'): continue
    cells = [c.strip() for c in line.strip().strip('|').split('|')]
    if len(cells) != 8: continue
    if cells[0] in ('英文', '---', '') or set(cells[0]) <= set('-: '): continue
    for i in range(0, 8, 2):
        en, zh = cells[i], cells[i+1]
        if en and zh and not set(en) <= set('-: '):
            vocab.append(dict(id='v%02d' % (len(vocab)+1), en=en, zh=zh))
assert len(vocab) >= 50, len(vocab)  # source table contains 56 word pairs

# ---------- 4. Formula reference ----------
formulas = [
 dict(id='f01', title='串联/并联可靠度', formula='串联 Rs=∏Ri；独立并联 Rp=1−∏(1−Ri)', when='系统可靠性框图；部件互相独立', example='两个 R=0.9 的模块串联→0.81；并联→0.99', trap='并联先求不可靠度再 1 减；串联才直接相乘', links=['m1-08']),
 dict(id='f02', title='MTBF / MTTR / 可用性', formula='A=MTBF/(MTBF+MTTR)；MTTR=总修复时间/修复次数', when='可修复系统的可用性与维修分析', example='30天坏3次累计修6h→MTTR=2h/次', trap='MTBF≠MTTF；可用性不是可靠度', links=['m1-08','m5-08']),
 dict(id='f03', title='关键路径与时差', formula='ES=max(紧前EF), EF=ES+D；LF=min(紧后LS), LS=LF−D；TF=LS−ES；FF=min(紧后ES)−EF', when='单/双代号网络图、赶工与关键路径', example='关键活动 TF=0；可有多条关键路径', trap='正推取大、逆推取小；总时差≠自由时差', links=['m8-01']),
 dict(id='f04', title='挣值 EVM', formula='CV=EV−AC；SV=EV−PV；CPI=EV/AC；SPI=EV/PV；EAC=BAC/CPI', when='项目进度/成本绩效与预测', example='PV=100,EV=80,AC=90→CV=−10,SV=−20,CPI≈0.889', trap='EV不是实际花费；CPI/SPI<1坏；EAC仅典型偏差用 BAC/CPI', links=['m8-02']),
 dict(id='f05', title='奈奎斯特与香农', formula='无噪 C=2W·log₂V；香农 C=W·log₂(1+S/N)；S/N=10^(dB/10)', when='信道容量/码元速率/带宽', example='W=6kHz 四进制→12kBaud、24kbps', trap='问Baud不乘log₂V；dB先转线性比', links=['m4-05']),
 dict(id='f06', title='子网划分', formula='借 b 位→2^b 个子网；剩 h 位→2^h−2 台；掩码=/（32−h）', when='CIDR/VLSM、可用主机数、网络地址', example='/24借2位→/26=255.255.255.192，每子网62台', trap='扣网络地址/广播地址；先满足主机数再校验子网数', links=['m4-04']),
 dict(id='f07', title='Cache 命中率/平均时间', formula='H=h/(h+m)；Ta=H·Tc+(1−H)·Tm', when='取指/取数命中率、平均访问时间', example='1000次访问50缺失→H=95%；Tc10ns/Tm100ns→Ta=14.5ns', trap='取指与取数命中率不同要按比例加权', links=['m1-03']),
 dict(id='f08', title='流水线与加速比', formula='T=(k+n−1)Δt；S=nk/(k+n−1)', when='k段流水线、n条指令、理想无阻塞', example='5段10条每条2ns→T=28ns，S≈3.57', trap='不是 nΔt；要加填充/排空；加速比上限k', links=['m1-07']),
 dict(id='f09', title='NPV/回收期/ROI', formula='NPV=Σ[(CI−CO)t/(1+r)^t]；静态回收期累计转正时点；ROI=(总收益−总成本)/总成本', when='投资决策/方案比选（TCO视角）', example='−100+60/1.1+60/1.21≈4.13万>0', trap='NPV折现，回收期不折现；别漏运维/迁移/培训成本', links=['m8-04']),
 dict(id='f10', title='期望值/决策树/报童', formula='EV=Σp×收益；报童利润=Σp×[售出利润×min(Q,D)−未售损失×max(Q−D,0)]', when='风险决策、不确定需求利润', example='售出赚40/未售亏20；算各Q期望利润取最大', trap='期望不是最可能结果；从叶到根算', links=['m8-05']),
 dict(id='f11', title='盈亏平衡/工程合作', formula='盈亏平衡产量=固定成本/(单价−单位变动成本)；合作时间=1/(1/t1+1/t2)', when='本量利/合作工程问题', example='甲20天乙30天→效率和1/12→合作12天', trap='分清“先做一部分再合作”；单位一致', links=['m8-07']),
 dict(id='f12', title='图论：MST/最短路/最大流', formula='MST=n−1条边、连通全图无环、权最小；最大流=最小割', when='网络规划/运筹', example='Kruskal按边权排序，避环；Prim从点扩展', trap='MST≠最短路径；Dijkstra不能处理负权；最大流=最小割容量', links=['m8-06']),
 dict(id='f13', title='贝叶斯与条件概率', formula='P(A│B)=P(B│A)P(A)/P(B)', when='已知结果反推原因/次品来源', example='全概率求分母，再算后验概率', trap='分母是条件事件概率不是 P(A)；独立才可直接相乘', links=['m8-07']),
 dict(id='f14', title='流水/数据公式速记', formula='H=h/(h+m)；(2^r≥k+r+1)海明；λt=期望失效数', when='Cache/校验/可靠性小题', example='10⁻⁶/h×1000h=10⁻³ 期望失效；4信息位需3校验位', trap='奇偶只检错；海明可纠1位；CRC用模2除', links=['m1-09']),
]

# ---------- 5. Confusions ----------
confusions = [
 dict(id='c01', title='可靠性与可用性', a='可靠性：规定时间/条件下不出错的能力（MTTF/MTBF/失效率）', b='可用性：需要时能提供服务的程度（A=MTBF/(MTBF+MTTR)）', key='可靠性看重不出错，可用性看故障时还能不能服务/恢复多快。', trap='可用性不是可靠度；MTTF 与 MTBF 使用对象不同。', links=['m1-08']),
 dict(id='c02', title='进程与线程', a='进程：资源分配独立单位，有独立地址空间/PCB', b='线程：CPU调度基本单位，共享所属进程资源/地址空间', key='进程像公司，线程像员工；线程不能创建进程，切换开销小。', trap='父子进程各有地址空间，不共享存储空间；同进程线程共享。', links=['m2-01']),
 dict(id='c03', title='阻塞与就绪', a='阻塞：等待 I/O/事件，资源未满足', b='就绪：资源已满足，只等 CPU 调度', key='阻塞→就绪看事件是否完成；阻塞不能直接到运行。', trap='就绪→运行靠调度；运行→阻塞是等待事件。', links=['m2-02']),
 dict(id='c04', title='分页、分段与段页式', a='分页：大小固定、按页、内部碎片、用户透明', b='分段：按逻辑模块、大小可变、外部碎片；段页式先分段再分页（1段表多页表）', key='分页看物理固定块，分段看逻辑意义；段页式结合二者。', trap='段页式不是一张页表；TLB减少访存次数。', links=['m2-05']),
 dict(id='c05', title='2NF、3NF 与 BCNF', a='2NF 消非主属性对候选键的部分依赖', b='3NF 再消传递依赖；BCNF 每个决定因素都含候选键', key='1原子→2去部分→3去传递→BCNF决定因素是键；A→B→C 最高2NF。', trap='2NF不消传递；BCNF可能不保持依赖；3NF允许主属性间传递。', links=['m3-04']),
 dict(id='c06', title='无损分解与保持函数依赖', a='无损：分解后自然连接能还原原关系', b='保持依赖：原 F 的每个依赖仍可由分解后的依赖推出', key='无损看“拼得回”，保持依赖看“规则还在不在”；两者独立。', trap='有公共属性≠无损；BCNF分解可能丢失依赖；两模式判据看交集决定差集。', links=['m3-05']),
 dict(id='c07', title='缓存穿透、击穿与雪崩', a='穿透=查不存在的数据，缓存与DB都没有', b='击穿=单个热点key过期瞬间大量请求；雪崩=大量key同时失效/缓存挂', key='穿透打“不存在”，击穿打“一个热点”，雪崩“一大片同时倒”。', trap='解法别混：布隆/空值；互斥/逻辑过期；TTL随机/多级/熔断。', links=['m10-08']),
 dict(id='c08', title='CQRS 与读写分离', a='CQRS：写模型/读模型分开，可不同存储，事件同步，最终一致', b='读写分离：同一数据库主从复制，写主读从，可能读到旧数据', key='CQRS是应用/模型层解耦，读写分离是数据库副本层复制。', trap='CQRS不必须微服务；读写分离不保证强一致；CQRS也有一致性风险。', links=['m3-09']),
 dict(id='c09', title='限流、熔断与降级', a='限流：控制入口请求速率', b='熔断：依赖故障时快速失败停止调用；降级：关非核心保核心', key='限流挡在外面，熔断断掉故障依赖，降级牺牲非核心保命。', trap='熔断不是限流；降级要提前设开关/优先级/回滚；熔断打开后要半开试探。', links=['m10-08']),
 dict(id='c10', title='悲观锁与乐观锁', a='悲观锁：先锁后做，阻塞等待，强一致/吞吐低', b='乐观锁：不加锁，提交时用 version/时间戳校验，冲突重试', key='悲观先占座，乐观先干事提交查版本；写多低并发用悲观，读多写少用乐观。', trap='乐观锁有冲突失败重试；Redis分布式锁过期/误删/主从丢锁，不保绝对。', links=['m10-09']),
 dict(id='c11', title='对称、非对称、哈希与数字签名', a='对称一把钥快；非对称公私钥慢（公加私解/私签公验）；哈希单向不可逆', b='数字签名=哈希摘要+发送方私钥签，接收方用发送方公钥验', key='对称保批量机密，非对称保分发/签名，哈希保完整，签名保来源/不可否认。', trap='签名不加密原文；数字信封用接收方公钥加密对称密钥；DH换钥、DSA只签名。', links=['m5-04']),
 dict(id='c12', title='认证与授权', a='认证：确认你是谁（口令/令牌/生物特征/MFA）', b='授权：决定你能访问/操作什么（DAC/MAC/RBAC/ABAC）', key='先认证后授权；登录是认证，能进哪个模块是授权。', trap='ACM行主体列客体；最小权限/默认拒绝；认证≠授权。', links=['m5-01','m5-05']),
 dict(id='c13', title='IPSec、SSL/TLS 与 SSH', a='IPSec 工作在网络层（AH认证、ESP可加密；传输/隧道模式）', b='SSL/TLS 在传输层之上保护TCP应用（HTTPS443）；SSH 22 远程登录/传文件', key='IPSec网络层，TLS传输入口，SSH应用层运维；都用混合加密/证书或密钥验证。', trap='TLS不是只用对称；SSH用公钥指纹/known_hosts；HTTPS默认443。', links=['m5-06']),
 dict(id='c14', title='SAAM、ATAM、CBAM 与 AHP', a='SAAM最早/场景/可维护；ATAM风险驱动多属性/四阶段/敏感点权衡点', b='CBAM做架构成本收益；AHP层次分析法（Saaty）是多准则决策', key='SAAM最早，ATAM看风险与权衡，CBAM算经济账，AHP是通用层次分析，不是架构评估法。', trap='2026回忆把AHP与CBAM混；ATAM不是只评性能；敏感点一个属性/权衡点多属性。', links=['m7-14']),
 dict(id='c15', title='管道-过滤器、批处理、黑板与隐式调用', a='管道-过滤器=数据流/流式实时/可串联；批处理=定时整批/实时差', b='黑板=数据为中心/共享知识源；隐式调用=事件发布订阅/松耦合/不保证处理', key='流式选管道，批量选批处理，共享数据选黑板，解耦通知选隐式调用。', trap='黑板不是分层；隐式调用事件不一定被处理；管道-过滤器不适合交互。', links=['m7-12']),
 dict(id='c16', title='include、extend 与泛化', a='include：基础用例必须包含的公共步骤（登录）', b='extend：可选/条件扩展（反馈）；泛化：父子用例特化（电话/邮件注册）', key='必需用include，可选条件用extend，特化用泛化；include箭头基础→被包含，extend箭头扩展→基础。', trap='include不是继承；extend不是必需；泛化不是扩展；用例图不画内部流程。', links=['m7-08']),
 dict(id='c17', title='静态/动态与黑盒/白盒', a='静态不运行（评审/检查/静态分析）；动态运行程序', b='黑盒看功能输入输出（等价类/边界/判定表）；白盒看代码覆盖（语句/判定/条件/路径）', key='静态/动态按是否运行分；黑盒/白盒按是否看内部结构分；两者是不同维度。', trap='静态≠白盒；100%语句覆盖不等于无缺陷；路径覆盖最强，条件覆盖不一定强于判定。', links=['m7-16']),
 dict(id='c18', title='RAG、微调与向量库/图谱', a='RAG：检索外部知识供生成，不改参数，可溯源', b='微调：更新模型参数；向量库：Embedding+ANN语义检索；图谱：实体关系/本体推理', key='RAG外挂证据，微调改模型；向量库管相似，图谱管关系，二者可组合。', trap='RAG不消灭幻觉；向量检索是近似/可能漏召回；图谱本体≠实例；知识截止/脏数据仍需治理。', links=['m10-03','m10-04','m10-05']),
 dict(id='c19', title='数据湖、数据仓库与数据中台', a='数据湖：原始多格式/schema-on-read/ELT/对象存储/开放表格式', b='数据仓库：结构化/schema-on-write/主题集成稳定历史；数据中台：数据资产化+统一治理服务', key='湖存原料、仓做成品、中台管资产与服务；湖不治理变沼泽。', trap='数据湖≠数据库/数据仓库；湖仓一体是结合；中台不是单一工具。', links=['m10-13','m3-10']),
 dict(id='c20', title='交换机、VLAN 与冲突域/广播域', a='交换机按MAC转发、隔离冲突域；默认不隔离广播域', b='VLAN在二层逻辑划分广播域；路由器隔离广播域', key='交换机每个端口独立冲突域；VLAN切广播域；路由器三层隔广播。', trap='集线器共享冲突域；交换机不隔离广播域（无VLAN时）；CSMA/CD用于半双工共享以太网。', links=['m4-06']),
]

# ---------- 6. Case templates ----------
case_templates = [
 dict(id='ct01', title='需求工程与需求管理', signal='需求分类/获取方法/评审/变更/基线/RTM/用例关系', skeleton=['结论/定义：业务/用户/系统需求；功能+非功能+设计约束','获取方法按场景选（访谈/问卷/现场/JRP/原型/文档/抽样）并说理由','分析建模：DFD 或用例/用例描述，验证评审/原型/验收标准','管理：基线、CCB变更、版本、双向RTM、状态跟踪'], keywords=['业务需求','用户需求','系统需求','QFD','PIECES','访谈/问卷/JRP','需求基线','CCB','需求跟踪矩阵'], example='2025下需求分类与获取、2024上六种获取、2025上RTM；2022上需求评审。', links=['m7-05','m7-06','m7-09']),
 dict(id='ct02', title='结构化分析 DFD', signal='画/补全 DFD、找错、数据流图/流程图/活动图对比、数据字典', skeleton=['四要素：外部实体、加工、数据流、数据存储','规则：每加工至少一入一出、数据流有名称方向、存储有入有出、父子平衡、存储不能直连存储','错误：黑洞/奇迹/灰洞/无名/无编号/方向反/父子不平衡','修正：给名称/编号/补流/改方向；数据字典定义四类条目'], keywords=['数据流图','数据字典','黑洞','奇迹','灰洞','父子平衡','加工/数据存储/外部实体'], example='2023上案例2、2024下案例1、2025下DFD、2026上案例5 DFD填空。', links=['m7-07']),
 dict(id='ct03', title='面向对象分析与 UML', signal='用例图/类图/状态图/顺序图/活动图/三种类/六关系', skeleton=['用例建模四阶段，用例描述基本流/备选流/前后置条件','类分类：实体类/边界类/控制类并举例','关系：依赖/关联/聚合/组合/泛化/实现，按耦合/生命周期判断','图选择：状态看状态转移、活动看流程并行、顺序看时间消息、通信看结构'], keywords=['参与者','用例关系','实体类/边界类/控制类','聚合/组合','状态图','活动图','顺序图'], example='2026下案例4 UML六关系；2025上案例1/2；2026上迁移用例关系。', links=['m7-08','m7-09','m7-10']),
 dict(id='ct04', title='架构风格与质量属性场景', signal='质量属性六要素、选架构风格、列构件、批处理vs管道-过滤器', skeleton=['写六要素场景：源/刺激/环境/制品/响应/度量','选风格给理由：实时流式→管道-过滤器；批量→批处理；共享数据→黑板','列构件与连接件，说明数据流/调用/消息','补充优点/局限/风险与改进'], keywords=['质量属性场景','刺激源/刺激/环境/制品/响应/度量','管道-过滤器','黑板','隐式调用','性能/可用性/安全/可修改性'], example='2026上案例1网络攻击检测；2026下案例1 AQI；2025上Q17；常考场景六要素与风格匹配。', links=['m7-12','m7-13','m11-02']),
 dict(id='ct05', title='架构评估 ABSD/ATAM/SAAM', signal='质量驱动设计、架构风险/敏感点/权衡点、效用树、ABSD六步', skeleton=['方法名+用途+步骤/输出（SAAM/ATAM/CBAM）','六要素场景与效用树/优先级','本项目架构决策与2个质量属性权衡、风险/敏感点','改进/复审/演化效果；不要混 AHP/架构风格'], keywords=['SAAM','ATAM四阶段','CBAM','质量属性效用树','风险/非风险','敏感点','权衡点','ABSD六步'], example='2026上迁移 SAAM/AHP/ABSD/DSSA；2025上Q17 SAAM；2024上论文ABSD；案例若问架构评估按步骤答。', links=['m7-14','m7-15']),
 dict(id='ct06', title='数据库范式、SQL 与事务', signal='函数依赖/候选键/BCNF/无损/保持依赖/SQL/触发器/事务/反规范化', skeleton=['求候选键/写函数依赖→判断范式','分解到BCNF/3NF并判断无损/保持依赖','补SQL/视图/触发器（BEFORE/AFTER、FOR EACH ROW、NEW/OLD）','说明反规范化/触发器优缺点与性能、事务并发/锁/恢复'], keywords=['函数依赖','候选键','2NF/3NF/BCNF','无损分解','保持依赖','触发器','ACID','2PL'], example='2025上案例4/2026上触发器SQL、2024上/下范式与SQL、2025上 Q4分解；常考判断+补空。', links=['m3-04','m3-05','m3-06','m3-07']),
 dict(id='ct07', title='高并发、Redis 缓存与锁', signal='超卖、热点key、缓存三问题、读写分离旧数据、悲观/乐观锁、主从/哨兵', skeleton=['找并发冲突/瓶颈（库存扣减、热点读、缓存与DB）','缓存策略与三问题防护；Redis 锁/原子扣减/过期/唯一值','MQ削峰+幂等+重试/死信；限流/熔断/降级；DB唯一/乐观锁/对账','主从读旧→写后读主/版本/粘性/延迟双删/核对；哨兵主观/客观下线'], keywords=['Redis SETNX/Lua','缓存穿透/击穿/雪崩','悲观锁/乐观锁/version','MQ幂等','限流/熔断/降级','主从/哨兵/Cluster','quorum'], example='2026上案例3、2026下案例2、2025下Redis、2026上论文高并发；喜欢给场景问机制/缺点/优化。', links=['m10-08','m10-09','m10-10']),
 dict(id='ct08', title='Web/微服务与支付回调安全', signal='前后端分离/MVC/SSO/负载均衡/支付回调幂等/重放/签名/推荐长尾', skeleton=['架构图填空/组件作用：前端/网关/服务/缓存/DB/MQ','微服务治理/一致性：网关、注册发现、配置、熔断、链路追踪、最终一致','支付回调：先验签→幂等→业务→对账；重复/重放/伪造分别对应','推荐：长尾/冷启动/内容推荐vs协同过滤，理由+方案'], keywords=['MVC/SSM','前后端分离','API网关','服务发现/熔断','幂等键','时间戳/TTL+nonce','签名/MAC','长尾/协同过滤'], example='2026下案例3 推荐/支付回调；2025上案例5 Web/MVC/SSM；2025下Web架构；常考技术作用/风险/方案。', links=['m4-07','m6-06','m11-05']),
 dict(id='ct09', title='AI、向量库/RAG、知识图谱与推荐', signal='RAG五步、向量库/ANN、知识图谱/本体、冷启动/长尾/幻觉治理', skeleton=['先解释概念与流程（RAG五步/向量库/图谱构建）','结合场景选型：语义检索/关系推理/内容特征/协同过滤','治理：切片/重排/元数据/引用/拒答/人工/评测/投毒清洗','量化效果与局限（采纳率/召回/时延/长尾/幻觉）'], keywords=['Embedding','HNSW/IVF/PQ','RAG不改参数','本体/实体对齐','冷启动','知识图谱','幻觉','引用/拒答/人工复核'], example='2026上论文向量库/RAG、2026下论文幻觉治理、2026上案例5在线学习、2026下案例3推荐；答流程+风险+效果。', links=['m10-03','m10-04','m10-05','m10-06']),
 dict(id='ct10', title='嵌入式、IoT 与云边端 AIoT', signal='四层 AIoT、MQTT QoS、时序库、FreeRTOS、边缘智能/OTA/弱网/嵌入式AI', skeleton=['四层架构：感知→边缘→AI决策→应用，写职责/数据流','协议/存储选型：MQTT QoS0/1/2、TDengine原因、设备OS','边缘价值/代价：低时延/断网自治 vs 算力/OTA一致性/安全/异构运维','嵌入式AI：概率性 vs 可控/确定；规则兜底/看门狗/回退/安全验证'], keywords=['感知/边缘/AI决策/应用','MQTT QoS0/1/2','时序数据库','FreeRTOS','边缘计算','OTA','断网自治','安全包络'], example='2026上案例2智慧养老/4 AIoT、2026下案例5嵌入式AI、2024下IoT；常考四层表、QoS选型、优缺点。', links=['m10-11','m10-14','m11-04']),
 dict(id='ct11', title='软件测试与质量', signal='测试层级/黑盒白盒/静态动态/性能/自动化/AI测试/缺陷闭环', skeleton=['策略：测试左移/分层/风险驱动，V模型对应','静态：评审/检查/静态分析；动态：黑盒等价/边界/判定表，白盒覆盖','专项：性能指标/场景、自动化分层/CI、移动端AI设备/模型/弱网/功耗/隐私','缺陷闭环/度量/灰度回滚/效果与局限'], keywords=['V模型','测试左移','等价类/边界值','白盒覆盖','性能P95','自动化回归','缺陷生命周期','设备矩阵/模型漂移'], example='2026上论文移动端AI测试、2025上传统与自动化融合、2024下/2025下静态动态、2025上Q50/51；案例可能问测试方案/缺陷。', links=['m7-02','m7-16','m7-17','m7-18']),
 dict(id='ct12', title='项目管理、安全与集成综合', signal='进度/成本/风险/质量/变更/CCB、安全CIA/容灾、企业集成方案', skeleton=['定目标/范围/干系人→过程（WBS/关键路径/EVM/风险/质量/变更）','安全：CIA/认证授权/加密/网络防护/审计/容灾RTO/RPO','集成：API/消息/ESB/数据标准/最终一致；不要只连总线不编排','效果：量化+不足+改进；计算写公式和单位'], keywords=['WBS','关键路径','EVM','CCB','风险应对','质量保证/控制','CIA','RTO/RPO','ESB/SOA','最终一致'], example='2024上/下项目题、2025上Q40变更CCB、2024下风险/质量、2021上SOA集成、2026下支付回调安全；常与具体场景混合。', links=['m8-01','m8-02','m8-03','m5-07','m5-08']),
]

# ---------- 7. Essay directions ----------
essay_dirs = [
 dict(id='d1', title='AI 工程与治理', anchor='2026下：大模型幻觉治理；2026上：向量数据库/RAG', examples=['论大模型幻觉治理技术的应用与实践','论向量数据库在系统中的应用（结合RAG）'], points=[dict(title='可信知识供给', keywords='RAG/Embedding/向量库/重排/引用', project='应急预案文档切片入 Milvus，元数据过滤+引用条款'), dict(title='幻觉分类与对应治理', keywords='事实/过时/张冠李戴/编造引用/推理/上下文', project='政策时效过滤、数字/日期调用结构化工具、无据拒答'), dict(title='安全与评测闭环', keywords='图谱/工具校验/人工复核/评测集/灰度/投毒', project='Neo4j 权责图谱、500条评测集、人工采纳率88%'), dict(title='效果与不足', keywords='采纳率/响应/长尾/增量索引', project='2.1s、88%采纳；新政策同步时延→增量索引')], sentence='幻觉治理不是让模型少说话，而是让它每句话有依据、能核验。', links=['m10-06','m10-03','m10-04']),
 dict(id='d2', title='高并发与分布式系统', anchor='2026上论文：高并发系统架构设计与实现', examples=['论高并发系统架构设计与实现','论高并发系统中的缓存与一致性设计'], points=[dict(title='多级缓存/Redis', keywords='本地+分布式缓存/三问题/Redis Cluster/锁', project='热点地图/工单缓存，SET NX+PX+Lua防超卖'), dict(title='异步削峰与消息', keywords='Kafka/分区/消费组/幂等/死信/积压', project='8000条/秒先入Kafka，Flink清洗聚合，消费幂等'), dict(title='限流熔断降级与扩容', keywords='令牌桶/熔断/隔离/降级/无状态/水平扩容', project='汛期热点大屏增量刷新、非核心降级，P95≤500ms'), dict(title='数据层与瓶颈', keywords='读写分离/分库分表/分区/慢SQL/预计算', project='工单按区县/时间分片，历史归档，Redis热点拆分')], sentence='高并发不是让每个请求都成功，而是让核心链路在过载时仍然可用。', links=['m10-08','m10-09','m10-10']),
 dict(id='d3', title='架构设计与评估', anchor='2026上论文：六边形架构；2024上：ABSD/性能/云原生', examples=['论六边形架构及其应用','论基于架构的软件设计方法（ABSD）'], points=[dict(title='领域核心与端口', keywords='端口/接口/依赖倒置/领域模型/可测试', project='事件协同核心定义 EventRepository/MapService/AiAnswerPort'), dict(title='适配器与技术隔离', keywords='HTTP/DB/MQ/LLM/GeoServer适配器', project='MQTT/EMQX、PostGIS/TDengine、Milvus/Neo4j 适配器'), dict(title='质量属性与ATAM', keywords='六要素/竞争/风险/敏感点/权衡点', project='性能缓存/异步、可用多副本/熔断、安全RBAC/审计'), dict(title='演进与效果', keywords='契约测试/灰度/可替换/技术债', project='替换GIS引擎不改领域，独立测试，可用性99.95%')], sentence='架构的本质不是追新，而是用稳定的边界让业务不随技术变化而变化。', links=['m7-15','m7-12','m7-14']),
 dict(id='d4', title='软件测试与质量', anchor='2026上论文：移动端AI测试；2025上：传统与自动化融合；2024下/2025下：静态/动态', examples=['论移动端 AI 测试实践','论静态测试和动态测试技术及应用'], points=[dict(title='测试策略与左移', keywords='V模型/分层/左移/风险驱动', project='需求/接口评审清单，单元/契约/端到端/性能分层'), dict(title='静态与自动化', keywords='评审/静态分析/CI/接口自动化/回归', project='SonarQube门禁，核心接口自动化180条，回归6h→45min'), dict(title='移动端AI专项', keywords='设备矩阵/模型漂移/弱网/功耗/隐私/灰度', project='真机云测、现场评测集、模型灰度/回滚、图片脱敏'), dict(title='性能与缺陷闭环', keywords='P95/JMeter/缺陷生命周期/灰度', project='压测派单/查询，386缺陷闭环，上线无P1故障')], sentence='AI测试不是只测模型准确率，而是测模型、设备、网络和人组成的整个系统。', links=['m7-18','m7-16','m7-17']),
 dict(id='d5', title='数据湖与数据工程', anchor='2026下论文：数据湖设计与实践；2024上：多源集成；2023上：数据转换和迁移', examples=['论数据湖的设计与实践','论多源数据集成方法及其应用'], points=[dict(title='数据域与采集', keywords='主题域/权威源/批流/CDC/API', project='8部门源接入，统一事件/时间/坐标/部门编码'), dict(title='对象存储与Iceberg', keywords='原始/精炼/服务层/schema-on-read/快照', project='MinIO+Iceberg，Flink流式入湖，分区/合并小文件'), dict(title='元数据与质量治理', keywords='目录/血缘/质量规则/主数据/小文件/权限', project='指标口径、质量校验、问题数据回流、分类分级脱敏'), dict(title='数据服务与效果', keywords='API/OLAP/大屏/知识库/可追溯', project='跨部门统计从小时到分钟，口径统一，数据服务可追溯')], sentence='数据湖建成的标志不是存了多少TB，而是业务能多快拿到可信数据。', links=['m10-13','m3-10','m6-07']),
 dict(id='d6', title='IT 运维与云安全', anchor='2026下论文：IT系统运维（含AI运维）；2025上：智能运维；2021上：DevSecOps', examples=['论 IT 系统运维应用与实践','论智能化运维技术与应用'], points=[dict(title='服务目录与运维流程', keywords='SLA/服务目录/事件/问题/变更/容量/连续性', project='七模块服务目录、值班升级、变更评审与回滚'), dict(title='可观测性', keywords='指标/日志/链路/Prometheus/Grafana/SkyWalking', project='指标+ELK日志+链路追踪，跨服务定位慢请求'), dict(title='AIOps降噪/根因/自动化', keywords='告警聚合/异常检测/根因/容量预测/Runbook', project='告警降噪70%，低风险自愈+审批/回滚/审计，MTTR−35%'), dict(title='安全、容灾与改进', keywords='DevSecOps/最小权限/备份/RTO/RPO/复盘', project='镜像/依赖扫描、审计、多副本、备份演练、复盘迭代')], sentence='AIOps不是无人运维，而是用数据把人从海量告警中解放出来做判断。', links=['m10-14','m5-08','m6-06']),
 dict(id='d7', title='嵌入式、IoT 与云边端', anchor='2026上/下案例：智慧养老/AIoT/嵌入式AI（论文迁移题，非原题）', examples=['论云边端协同的 AIoT 系统设计与应用','论边缘智能在物联网系统中的应用'], points=[dict(title='四层架构与边缘价值', keywords='感知/边缘/AI决策/应用/低时延/断网自治', project='3.2万终端，边缘网关预处理+告警初判，云端训练/全局分析'), dict(title='协议与时序存储', keywords='MQTT QoS0/1/2/TDengine/FreeRTOS', project='积水/井盖QoS1幂等，求助QoS2，TDengine降采样/过期'), dict(title='边缘AI/OTA与安全', keywords='量化剪枝/灰度OTA/签名/弱网补传/规则兜底', project='边缘网关模型版本/回滚，断网缓存补传，数据脱敏/证书'), dict(title='效果与局限', keywords='时延/成功率/带宽/异构运维/模型版本', project='边缘响应<200ms、弱网补传、带宽降低；承认运维/异构挑战')], sentence='云边端不是三套孤岛，AI给边缘带来智能，但不能牺牲嵌入式最看重的确定性。', links=['m10-11','m10-14','m11-04']),
 dict(id='d8', title='成本效益与项目管理', anchor='2025下系分：成本效益分析；2023上：可行性；2024下：业务流程；2022上：原型法', examples=['论成本效益分析方法','论需求分析方法及应用（或软件项目质量管理）'], points=[dict(title='全生命周期成本TCO', keywords='建设/集成/迁移/培训/运维/风险/机会成本', project='自建vs采购云服务，列33个月及后续运维/更新成本'), dict(title='收益与方法', keywords='直接/间接/可货币化/无形/NPV/回收期/ROI/敏感性', project='折现率8%，分两期比较，NPV/回收期/敏感性分析'), dict(title='阶段决策与效果', keywords='分期/阶段门/预算准备金/滚动复盘', project='一期先物联/事件/GIS，AI和部分运维二期；回收期约4.6年'), dict(title='难点与改进', keywords='无形收益/折现率/预测偏差/成本波动', project='季度滚动复核、实际数据校准、变更重新评估')], sentence='成本效益分析不是财务部门的一次算账，而是贯穿方案选择、范围取舍和风险应对的持续过程。', links=['m8-04','m8-02','m6-04']),
]

# ---------- 8. Quiz bank from points ----------
quiz_bank = []
for p in points:
    q = p['quiz']
    quiz_bank.append(dict(id='q-' + p['id'], pointId=p['id'], module=p['module'], question=q['q'], options=q['options'], a=q['a'], explain=q['explain']))
assert len(quiz_bank) >= 20

# ---------- 9. Meta ----------
meta = dict(
    title='系统分析师应试知识图谱', version='2026.12 v1', target='2027 上半年软考高级·系统分析师',
    examNote='2026 上/下两期系分均考：综合+案例连考240分钟、论文120分钟、各科75分/45分合格；2027官方具体安排未发布，以准考证为准。',
    sourceNote='内容基于《软考系统分析师_知识点应试汇总.md》与《高频考点速记卡.md》重构；2026为系统架构设计师回忆版迁移，不是系分原卷，2026下架构综合无题目正文。',
    pointCount=len(points), p0Count=p0_count, cardCount=len(cards), vocabCount=len(vocab), quizCount=len(quiz_bank), moduleCount=len(modules),
)
data = dict(meta=meta, modules=modules, points=points, cards=cards, formulas=formulas, confusions=confusions, quizBank=quiz_bank, caseTemplates=case_templates, essayDirections=essay_dirs, vocab=vocab)

# Cards came from Markdown tables; strip inline emphasis/code markers so the web UI
# shows clean prose rather than literal ** or backticks. Content words stay unchanged.
def strip_md(value):
    if isinstance(value, str):
        return value.replace('**', '').replace('`', '')
    if isinstance(value, list):
        return [strip_md(x) for x in value]
    if isinstance(value, dict):
        return {k: strip_md(v) for k, v in value.items()}
    return value

data = strip_md(data)
js = '/* 软考系统分析师·应试知识图谱 data：由 data_src/build_data.py 生成，内容来源见 meta.sourceNote */\nwindow.ATLAS_DATA = ' + json.dumps(data, ensure_ascii=False, indent=1) + ';\n'
io.open(OUT_JS, 'w', encoding='utf-8', newline='\n').write(js)
print('points', len(points), 'P0', p0_count, 'cards', len(cards), 'vocab', len(vocab), 'formulas', len(formulas), 'confusions', len(confusions), 'cases', len(case_templates), 'essays', len(essay_dirs), 'quiz', len(quiz_bank))
print('data.js bytes', os.path.getsize(OUT_JS))
