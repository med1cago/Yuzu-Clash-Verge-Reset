import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'

import { useTrafficData } from '@/hooks/use-traffic-data'
import { peekUntilKey } from '@/services/bus/peek'
import { currentLineLabel, type LineStatus } from '@/services/node-comparison'
import parseTraffic from '@/utils/parse-traffic'

import { notices } from './diagnosis'
import { takeGreeting } from './greetings'
import { useIntroProgress } from './intro/preferences'
import { useSqueezeSound } from './use-squeeze-sound'
import { useWidgetPortrait, useWidgetSize } from './use-widget-portrait'
import head from './widget-art/idle.png'
import knowing from './widget-art/phone-knowing.png'
import pout from './widget-art/phone-pout.png'
import sad from './widget-art/phone-sad.png'
import smile from './widget-art/phone-smile.png'
import surprise from './widget-art/phone-surprise.png'
import phoneWink from './widget-art/phone-wink.png'
import phone from './widget-art/phone.png'
import still from './widget-art/still.png'
import './widget-preview.scss'

const lines = {
  hello: [
    { text: '找我呀？点一下就好啦。\n右键可以看当前线路。', portrait: phone },
  ],
  chat: [
    { text: '嗯？没事也可以叫我呀。', portrait: smile },
    { text: '你刚才是不是想戳我的发夹？', portrait: knowing },
    {
      text: '啊哈哈，抓到一个偷偷摸鱼的。\n……我？我在值班呀。',
      portrait: knowing,
    },
    { text: '今天的计划？\n陪你把没做完的事做完。', portrait: phoneWink },
    { text: '有点想喝柠檬汽水了。\n要冰的，冰块多一点。', portrait: phone },
    {
      text: '我数到三，我们一起伸个懒腰。\n一、二……你怎么抢跑！',
      portrait: surprise,
    },
    { text: '刚才想跟你说什么来着……\n一看见你就忘了。', portrait: pout },
    { text: '我在练习隐身。\n……你怎么一下就找到我了？', portrait: surprise },
    { text: '你凑近一点。\n……没什么，就想骗你过来。', portrait: phoneWink },
    // Everyday chat.
    { text: '轻点啦，刚才那一下，\n我鼻尖都碰到手机了。', portrait: pout },
    { text: '你刚才划过去，又退回来了。\n想捏就直说嘛。', portrait: knowing },
    { text: '这边这边！\n给你留了个靠窗的位置。', portrait: phoneWink },
    { text: '我在等外卖...再等几天也行。', portrait: phone },
    { text: '今天的第一口奶茶给你。\n珍珠我先捞走了。', portrait: smile },
    { text: '谁说我矮了？\n你去设置里选个「大」试试。', portrait: pout },
    {
      text: '看我干嘛，想要壁纸？\n我这张自拍可没开美颜哦。',
      portrait: knowing,
    },
    { text: '电子木鱼在隔壁。\n敲我只加好感度哦。', portrait: phoneWink },
    { text: '等一下，我回个消息。\n……好，回了个「好」。', portrait: phone },
    { text: '刚才那个表情包别撤回！\n我还没存呢！', portrait: surprise },
    { text: '今天也算出门了。\n你把我从右边拖到了左边。', portrait: smile },
    { text: '这撮刘海是我特意翘起来的。\n别摁，别摁！', portrait: pout },
    { text: '你说的「马上就睡」，\n是从哪一集开始算呀？', portrait: knowing },
    {
      text: '刚想搜个东西，打开浏览器，\n然后……我想搜什么来着？',
      portrait: phone,
    },
    {
      text: '谁把前置摄像头打开了？\n哦，是我自己的手机。吓死。',
      portrait: surprise,
    },
    { text: '今天主打一个陪伴。\n你忙你的，我坐这儿晃晃腿。', portrait: smile },
    {
      text: '别把我放在发送键旁边呀。\n我怕你手一滑，把我发群里。',
      portrait: pout,
    },
    {
      text: '我手机里有个相册叫「待看」。\n里面已经有三百张截图了。',
      portrait: phone,
    },
    {
      text: '你刚才那声叹气，\n我隔着屏幕都听见了。歇会儿？',
      portrait: knowing,
    },
    {
      text: '要不要跟我搭个子？\n你负责点歌，我负责切歌。',
      portrait: phoneWink,
    },
    {
      text: '楼下那只猫今天肯蹭我了！\n好吧，蹭的是我手里的袋子。',
      portrait: smile,
    },
    { text: '不许拿鼠标尖尖戳脸。\n换成小手再来。', portrait: pout },
    {
      text: '你也会把耳机摘下来，\n确认一下刚才有没有外放吗？',
      portrait: surprise,
    },
    { text: '我把闹钟提前了五分钟。\n这样就能多赖五分钟了。', portrait: phone },
    { text: '这张图我见过。\n上次你也让我假装第一次看。', portrait: knowing },
    {
      text: '说好拍合照的，怎么只有我？\n……哦，你用的是截图。',
      portrait: phoneWink,
    },
    {
      text: '今天有件小事想炫耀。\n我撕酸奶盖，撕得特别完整。',
      portrait: smile,
    },
    { text: '我都打好一大段字了。\n算了，发个猫猫头吧。', portrait: pout },
    { text: '你回来啦。\n刚好，我也才到一小会儿。', portrait: smile },
    // Network tips.
    {
      text: 'Wi-Fi 满格还上不了网？\n满格只说明无线信号强哦。',
      portrait: knowing,
    },
    {
      text: '网址里的域名怎么找到 IP？\n这事儿一般归 DNS 管。',
      portrait: phone,
    },
    {
      text: '100 Mbps 换成下载速度，\n理论上限是 12.5 MB/s 哦。',
      portrait: phoneWink,
    },
    {
      text: '测速飞快，游戏还卡？\n看看延迟和丢包，别光盯着带宽。',
      portrait: surprise,
    },
    {
      text: '延迟一会儿 20，一会儿 200，\n这种忽高忽低就叫抖动。',
      portrait: phone,
    },
    {
      text: 'Ping 不通，网页却能开？\n有些服务器不回 Ping。',
      portrait: knowing,
    },
    {
      text: '想知道卡在哪一段？\n路由追踪能看看沿途的站点。',
      portrait: phoneWink,
    },
    { text: '追踪里有一跳全是星号？\n可能只是那一跳没回话。', portrait: phone },
    {
      text: '离路由器近，试试 5 GHz。\n隔了几堵墙，2.4 GHz 往往更稳。',
      portrait: smile,
    },
    {
      text: 'Wi-Fi 名字里的 5G，\n一般指 5 GHz，跟手机 5G 不同。',
      portrait: surprise,
    },
    {
      text: '上传一跑满，语音就卡？\n试试给上传留点余量。',
      portrait: knowing,
    },
    {
      text: '视频能提前缓冲一小段。\n游戏可没法预判你的走位呀。',
      portrait: phone,
    },
    {
      text: '127.0.0.1 指的是自己。\n电脑找电脑，手机找手机。',
      portrait: phoneWink,
    },
    {
      text: '同一个 IP 上能跑好多服务。\n找哪一个，还得看端口号。',
      portrait: phone,
    },
    {
      text: '规则模式下，有些网站会直连。\n开着代理也不一定每次都绕路哦。',
      portrait: smile,
    },
    {
      text: '开了系统代理，游戏却没走？\n有些程序不读系统代理设置。',
      portrait: knowing,
    },
    {
      text: '全局选 Tokyo Select 后，\n换线路就去下面同名的组里选。',
      portrait: phoneWink,
    },
    { text: '全局选了 REJECT？\n交给它的请求可就全被拒绝啦。', portrait: pout },
    { text: '节点测速那串毫秒数，\n还得看测的是哪个网址。', portrait: phone },
    {
      text: '节点名字里写着「东京」，\n可不代表数据一路直飞东京哦。',
      portrait: knowing,
    },
  ],
  secret: [
    {
      text: '0x54494D45 0x204C494D\n0x49542045 0x58434545\n0x00444544',
      portrait: knowing,
    },
  ],
  happy: [
    { text: '收到两下！那我也回你两下。\n嗨、嗨！', portrait: phoneWink },
    { text: '啊哈哈，这么喜欢叫我呀？', portrait: smile },
    { text: '好啦好啦，听见啦！', portrait: smile },
  ],
  pat: [
    { text: '……等一下。\n我可没说让你把手拿开。', portrait: knowing },
    { text: '轻一点，发夹要歪啦。', portrait: pout },
    { text: '唔……就再摸五秒哦。', portrait: smile },
  ],
  drag: [
    { text: '欸，搬家也不提前说一声？', portrait: surprise },
    { text: '慢点慢点，我的发夹！', portrait: surprise },
    { text: '这里视野不错。就这儿吧。', portrait: smile },
  ],
  edge: [
    { text: '再往那边挪，我就只剩发夹啦！', portrait: surprise },
    { text: '好啦，给你腾地方。', portrait: pout },
  ],
  hover: [
    { text: '在犹豫要不要点我吗？', portrait: knowing },
    { text: '嗯？有事找我？', portrait: phone },
    { text: '我看见你啦。', portrait: phoneWink },
  ],
  idle: [
    { text: '忙你的，我就在这儿。', portrait: phone },
    { text: '肩膀放松一点啦。', portrait: smile },
    { text: '要不要去倒杯水？我帮你占着位置。', portrait: phoneWink },
  ],
  wake: [
    { text: '……我才没睡。\n刚才是在听你有没有叫我。', portrait: pout },
    { text: '啊，轮到我值班了吗？', portrait: surprise },
  ],
  status: [{ text: '正在读取线路…', portrait: phone }],
}
const faultGroups = [
  {
    name: '常用',
    items: [
      {
        id: 'offline',
        label: '完全断网',
        portrait: sad,
        title: '好像断网了',
        detail: '哎呀，电脑一直显示没联网。',
        action: '你先看看 Wi-Fi 有没有断开吧。',
        technical:
          '系统连续 10 秒报告离线（navigator.onLine 为 false）。这项检测不区分网卡断开和上游断网。',
        hint: '用网线的话，看看插头有没有松。也可以用手机连同一个 Wi-Fi 试试。',
      },
      {
        id: 'crash',
        label: '内核崩溃',
        portrait: surprise,
        title: '代理内核停了',
        detail: '哎呀，Mihomo 刚才意外退出了，走代理的应用可能连不上网。',
        action: '你可以去设置里点「一键诊断」，看看内核恢复了没。',
        technical: '检测到 Mihomo 进程意外退出，与内核接口暂时无响应不同。',
        hint: '要是又停了，看看退出前的几行日志里，有没有提到配置或端口冲突。',
      },
      {
        id: 'missing',
        label: '文件缺失',
        portrait: pout,
        title: '有个文件找不到了',
        detail: '咦，刚才要用的文件不在原来的位置了。',
        action: '你可以先翻一下日志，看看缺的是哪个文件。',
        technical:
          '启动或加载配置时返回文件未找到错误，尚不能确定文件是被移动还是删除。',
        hint: '如果没挪过它，再看看安全软件的隔离记录。',
      },
      {
        id: 'timeout',
        label: '线路超时',
        portrait: sad,
        ...notices.timeout,
      },
    ],
  },
  {
    name: '网络',
    items: [
      {
        id: 'limited',
        label: '假联网',
        portrait: sad,
        title: '连上了却打不开网页',
        detail: '咦，明明显示连上了，怎么好几个网站都打不开？',
        action: '你可以先点一下「一键诊断」。',
        technical:
          '系统在线且存在 IPv4 路由，但同一出口在 60 秒内至少两轮访问多个目标，累计失败不少于 4 次，近期未观察到成功连接。',
        hint: '用的是公共 Wi-Fi 吗？看看有没有跳出登录页。已经登录的话，再测测节点延迟。',
      },
      {
        id: 'dns',
        label: '解析失败',
        portrait: sad,
        ...notices.dns,
        technical:
          'DNS 查询失败，未取得目标域名的地址。错误可能发生在本机或代理线路。',
        detail: '咦，没查到这个域名对应的地址，网站可能打不开。',
      },
      {
        id: 'certificate',
        label: '证书异常',
        portrait: surprise,
        title: '证书没通过验证',
        detail: '这次没能确认对方的身份，连接停下来了。',
        action: '你先看看电脑时间对不对，网址有没有写错。',
        technical: 'TLS 握手时证书校验失败，无法确认服务器身份。',
        hint: '都没问题的话，可以请服务方检查证书。先别关掉证书验证。',
      },
      {
        id: 'authentication',
        label: '节点认证',
        portrait: pout,
        title: '节点没通过认证',
        detail: '这条线路没认出你的登录信息。',
        action: '你可以先看看订阅有没有到期。',
        technical:
          '代理认证失败，可能涉及账号、密码或节点密钥。仅凭此错误无法判断订阅是否过期。',
        hint: '如果刚改过密码或重置过密钥，记得核对订阅里的节点信息。',
      },
      {
        id: 'refused',
        label: '连接被拒',
        portrait: sad,
        title: '连接被拒绝了',
        detail: '请求发过去了，可对方没接受这次连接。',
        action: '你可以先核对一下地址和端口号。',
        technical:
          '连接返回 Connection refused。目标端口可能没有服务监听，也可能是中间设备主动拒绝。',
        hint: '如果只有这个节点连不上，可以问问服务方，这个端口还在用吗？',
      },
    ],
  },
  {
    name: '系统',
    items: [
      {
        id: 'conflict',
        label: '代理冲突',
        portrait: surprise,
        title: '代理连接先暂停了',
        detail:
          '哎呀，另一个 Verge 或 SakuraCat 也开着。为了避免冲突，这边先暂停了。',
        action: '想用这边的话，先退出另一个，再开启连接吧。',
        technical:
          'Windows 隔离保护检测到另一个 Verge 或 SakuraCat 进程，已暂停本应用启用的系统代理或 TUN。',
        hint: '关掉窗口后，程序可能还在后台。你可以看看任务栏右下角的托盘。',
      },
      {
        id: 'takeover',
        label: '代理被改',
        portrait: surprise,
        title: '系统代理指向了别处',
        detail: '咦，系统代理跟 Verge 里设的不一样了。可能还有别的软件在管它。',
        action: '你可以先看看后台还开着哪个代理。',
        technical:
          '连续两次检查发现系统代理地址、端口或 PAC 配置与 Verge 不符。未确认是哪个程序改动的。',
        hint: '也可以核对系统代理地址和自动配置脚本（PAC）。如果是单位统一设置的，先别改。',
      },
      {
        id: 'port',
        label: '端口占用',
        portrait: surprise,
        title: '端口被占用了',
        detail: '哎呀，Verge 要用的端口已经有程序在用了。',
        action: '你可以先去日志里找一下端口号。',
        technical: '本机套接字绑定失败，指定地址和端口已被占用（EADDRINUSE）。',
        hint: '打开资源监视器，在「网络」里的「侦听端口」找这个号码，就能看到是哪个程序在用。',
      },
      {
        id: 'core',
        label: '内核无响应',
        portrait: sad,
        ...notices.core,
      },
      {
        id: 'service',
        label: '服务离线',
        portrait: pout,
        title: '后台服务出了点问题',
        detail: '有些功能得靠这个服务才能用，虚拟网卡也可能受影响。',
        action: '你可以去设置里看看服务有没有启动。',
        technical:
          'Verge 后台服务操作或状态检查失败。内核进程的运行状态需单独确认。',
        hint: '如果装好了却启动不了，看看系统事件日志里有没有报错。',
      },
      {
        id: 'tun',
        label: '虚拟网卡',
        portrait: surprise,
        title: '虚拟网卡没正常工作',
        detail: 'TUN 这边出了点问题，有些应用可能没走代理。',
        action: '先去设置里看看后台服务开着没。',
        technical: 'TUN 设备操作失败，或启用虚拟网卡需要的后台服务尚不可用。',
        hint: '服务正常的话，再翻翻日志，看看有没有权限不足或网卡重名的提示。',
      },
    ],
  },
  {
    name: '配置',
    items: [
      {
        id: 'coreFile',
        label: '内核文件',
        portrait: pout,
        title: '内核文件有异常',
        detail: '我没能读到完整的内核文件。现在还能用的话，先别急着重启。',
        action: '你可以先看看安全软件有没有把它隔离。',
        technical:
          '当前内核文件连续两次未通过检查。检查项包括文件可读性、PE 标头和节区边界。',
        hint: '再去安装目录看看，当前选的内核文件还在不在、能不能读取。',
      },
      {
        id: 'yamlUnchecked',
        label: '未检查',
        portrait: pout,
        title: '有份配置太大了',
        detail: '文件超过了 8 MiB，这次没检查它的格式。',
        action: '如果刚改过配置，可以手动校验一下。',
        technical:
          '后台巡检跳过了超出读取上限的 YAML 文件，无法判断格式是否正确。',
        hint: '请检查基础配置、订阅列表和当前配置的文件大小。',
      },
      {
        id: 'settingsFile',
        label: '基础文件',
        portrait: pout,
        title: '基础配置读不出来',
        detail: '设置或订阅列表里，有文件找不到、打不开，或者格式不对。',
        action: '你可以先备份配置，再看看最近改过哪些文件。',
        technical:
          'config.yaml、verge.yaml 或 profiles.yaml 中有文件连续两次未通过检查。检查项包括可读性、非空和 YAML 格式。',
        hint: '在配置目录里找找 config.yaml、verge.yaml 和 profiles.yaml，看看有没有缺失或变空。',
      },
      {
        id: 'profileFile',
        label: '订阅文件',
        portrait: sad,
        title: '当前配置读不出来',
        detail: '这份配置可能不见了，也可能是内容没写完整。',
        action: '先把现有文件备份一下吧。',
        technical:
          '当前配置文件连续两次未通过检查。检查可读性及文件大小，8 MiB 以内还检查 YAML 顶层结构。',
        hint: '用的是远程订阅，可以试着更新一次。本地配置的话，拿上次能用的备份对照一下。',
      },
      {
        id: 'config',
        label: '格式错误',
        portrait: pout,
        title: '配置没通过检查',
        detail: '哎呀，这次改的配置或脚本可能还没生效。',
        action: '你可以先看看日志里说的是哪一行。',
        technical:
          '配置或脚本未通过校验。YAML 语法错误和脚本执行错误都可能阻止配置生效。',
        hint: '如果是 YAML，顺便看看上一行。少个冒号、漏个引号，或者缩进没对齐，都可能出错。',
      },
      {
        id: 'expired',
        label: '订阅过期',
        portrait: sad,
        title: '订阅到期了',
        detail: '按我看到的日期，这份订阅已经到期了，节点可能会连不上。',
        action: '你可以去服务商那边核对一下到期时间。',
        technical:
          '当前时间已超过订阅记录中的到期时间（expire）。本地记录可能尚未同步续费结果。',
        hint: '已经续过费了？看看登录的账号对不对，再更新一下这份订阅。',
      },
      {
        id: 'update',
        label: '更新失败',
        portrait: sad,
        title: '订阅没更新成功',
        detail: '这次更新没能确认生效，可能还在用之前的配置。',
        action: '你先看看订阅上次是什么时候更新的。',
        technical:
          '手动或定时更新订阅失败。仅凭更新失败不能确定当前节点是否可用。',
        hint: '再看看配置有没有通过检查、订阅地址有没有变。发截图时记得遮住订阅链接。',
      },
      {
        id: 'empty',
        label: '节点为空',
        portrait: pout,
        title: '有个组里没节点',
        detail: '咦，有个策略组空着，分到这里的请求可能会连不上。',
        action: '你可以先看看订阅里还有没有节点。',
        technical: '至少一个可见策略组的成员数为 0，其他组可能仍有可用节点。',
        hint: '其他组都有节点的话，再看看这个组的筛选条件和引用的名字。',
      },
    ],
  },
  {
    name: '诊断',
    items: [
      { id: 'route', label: '路由缺失', portrait: sad, ...notices.route },
      { id: 'zero', label: '端口为零', portrait: pout, ...notices.zero },
      { id: 'localDns', label: '本机解析', portrait: sad, ...notices.localDns },
      {
        id: 'interrupted',
        label: '诊断中断',
        portrait: surprise,
        ...notices.interrupted,
      },
    ],
  },
  {
    name: '线路',
    items: [
      { id: 'failed', label: '请求失败', portrait: sad, ...notices.failed },
      {
        id: 'unexpected',
        label: '响应异常',
        portrait: surprise,
        ...notices.unexpected,
      },
      { id: 'direct', label: '走了直连', portrait: knowing, ...notices.direct },
      { id: 'unknown', label: '出口未知', portrait: pout, ...notices.unknown },
    ],
  },
] as const
const fallback = {
  id: 'unclassified',
  label: '未知错误',
  portrait: surprise,
  ...notices.unclassified,
} as const
type Fault = typeof fallback | (typeof faultGroups)[number]['items'][number]

export type FaultId = Fault['id']
export type FaultIncident = {
  kind: FaultId
  at: number
  code?: string
  context?: string
}
const reports: Fault[] = [
  fallback,
  ...faultGroups.flatMap<Fault>((g) => g.items),
]
type Mood = keyof typeof lines
type Scene = Mood | 'quiet' | 'sleep'
const clamp = (n: number, low: number, high: number) =>
  Math.max(low, Math.min(high, n))
const home = { left: false, y: 1 }

function squeeze(button: HTMLButtonElement) {
  button.dataset.pressed = String(performance.now())
}

function release(button: HTMLButtonElement) {
  const picture = button.querySelector('picture')
  if (picture && performance.now() - Number(button.dataset.pressed) < 32) {
    // Flush the compressed pose for taps that finish before the first paint.
    picture.style.transition = 'none'
    void picture.offsetWidth
    picture.style.removeProperty('transition')
  }
  delete button.dataset.pressed
}

function LiveLine() {
  const [status, setStatus] = useState<LineStatus>({
    state: 'loading',
    label: '正在读取线路…',
  })
  const {
    response: { data, error },
  } = useTrafficData()
  useEffect(() => {
    let active = true
    void currentLineLabel()
      .catch(
        (): LineStatus => ({
          state: 'failed',
          label: '读取失败，请再右键点我一次',
        }),
      )
      .then((value) => {
        if (active) setStatus(value)
      })
    return () => {
      active = false
    }
  }, [])
  const rate = (n: number) => parseTraffic(n).join(' ') + '/s'
  const traffic =
    !data || error
      ? '暂时读不到速率'
      : '↑ ' + rate(data.up) + '　↓ ' + rate(data.down)
  return (
    <span style={{ overflowWrap: 'anywhere' }}>
      {status.label}
      {status.state === 'ready' && '\n' + traffic}
    </span>
  )
}

export default function WidgetPreview({
  incident,
  dismiss,
  onReading,
}: {
  incident?: FaultIncident
  dismiss?: () => void
  onReading?: (reading: boolean) => void
}) {
  const fault = incident
    ? (reports.find((item) => item.id === incident.kind) ?? fallback)
    : null
  const [speech, setSpeech] = useState<{
    scene: Scene
    text: string
    portrait?: string
  }>({
    scene: fault ? 'status' : 'hello',
    ...(fault ? { text: '' } : lines.hello[0]),
  })
  const { scene, text } = speech
  const [lineRequest, setLineRequest] = useState(0)
  const invitationActiveRef = useRef(false)
  const [inviting, setInviting] = useState(false)
  useEffect(() => {
    let timer = 0
    function sync() {
      window.clearTimeout(timer)
      const remaining = Number(localStorage.getItem(peekUntilKey)) - Date.now()
      invitationActiveRef.current = remaining > 0 && remaining <= 2500
      setInviting(invitationActiveRef.current)
      if (remaining > 0 && remaining <= 2500)
        timer = window.setTimeout(() => {
          invitationActiveRef.current = false
          setInviting(false)
        }, remaining)
    }
    timer = window.setTimeout(sync, 0)
    window.addEventListener('storage', sync)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('storage', sync)
    }
  }, [])
  const [locked, setLocked] = useState(false)
  const [size] = useWidgetSize()
  const sound = useSqueezeSound()
  const [, countTap] = useIntroProgress()
  const [dock, setDock] = useState(home)
  const [moving, setMoving] = useState<'left' | 'right' | null>(null)
  const [reading, setReading] = useState(false)
  const [viewport, setViewport] = useState({
    width: window.innerWidth,
    height: window.innerHeight,
  })
  const rootRef = useRef<HTMLDivElement>(null)
  const pressRef = useRef<{
    id: number
    x: number
    y: number
    dx: number
    dy: number
    left: boolean
    drag: boolean
    button: HTMLButtonElement
    held: boolean
  } | null>(null)
  const holdRef = useRef(0)
  const tapRef = useRef(0)
  const hoverRef = useRef(0)
  const lastHoverRef = useRef(0)
  const lastRef = useRef<Partial<Record<Mood, string>>>({})
  const lastSpokenRef = useRef<string | undefined>(undefined)
  const { width, height } = viewport
  const right = width - size - 12
  const range = Math.max(1, height - size - 66)
  const x = dock.left ? 12 : right
  const y = 54 + dock.y * range
  const facingLeft = moving ? moving === 'right' : !dock.left
  const info = fault && 'info' in fault && fault.info
  const [choice] = useWidgetPortrait()
  const portrait =
    scene === 'sleep'
      ? choice === 'head'
        ? still
        : smile
      : fault && scene === 'status'
        ? fault.portrait
        : choice === 'head'
          ? head
          : (speech.portrait ?? phone)

  function show(next: Scene) {
    if (next !== 'status') setReading(false)
    else if (!fault) setLineRequest((request) => request + 1)
    window.clearTimeout(hoverRef.current)
    window.clearTimeout(tapRef.current)
    tapRef.current = 0
    if (next === 'secret') setLocked(true)
    if (next !== 'quiet' && next !== 'sleep') {
      const pool = lines[next].filter(
        (line) => line.text !== lastRef.current[next],
      )
      const greeting =
        next === 'chat' || next === 'wake' || next === 'idle'
          ? takeGreeting(pool.length, lastSpokenRef.current)
          : undefined
      const message =
        greeting ??
        pool[Math.floor(Math.random() * pool.length)] ??
        lines[next][0]
      lastSpokenRef.current = message.text
      lastRef.current[next] = message.text
      setSpeech({ scene: next, ...message })
    } else {
      setSpeech({ scene: next, text: '' })
    }
  }

  // Dismissing the bubble must not shorten the lock.
  useEffect(() => {
    if (!locked) return
    const timer = window.setTimeout(() => setLocked(false), 5000)
    return () => window.clearTimeout(timer)
  }, [locked])

  useEffect(() => {
    const resize = () =>
      setViewport({ width: window.innerWidth, height: window.innerHeight })
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (dismiss) dismiss()
        else show('quiet')
      }
    }
    window.addEventListener('resize', resize)
    window.addEventListener('keydown', close)
    return () => {
      window.removeEventListener('resize', resize)
      window.removeEventListener('keydown', close)
      for (const timer of [tapRef, hoverRef, holdRef])
        window.clearTimeout(timer.current)
    }
  }, [dismiss])

  useEffect(() => {
    if (!reading || !onReading) return
    onReading(true)
    return () => onReading(false)
  }, [reading, onReading])

  useEffect(() => {
    if (fault && scene === 'status' && !moving) {
      if (reading) return
      // Keep the incident available from the badge after the card fades.
      const timer = window.setTimeout(() => show('quiet'), 5500)
      return () => window.clearTimeout(timer)
    }
    if (fault || moving || scene === 'sleep') return
    if (inviting && scene !== 'secret' && scene !== 'status') {
      window.clearTimeout(hoverRef.current)
      window.clearTimeout(tapRef.current)
      tapRef.current = 0
      if (scene !== 'quiet') {
        const timer = window.setTimeout(() => show('quiet'), 0)
        return () => window.clearTimeout(timer)
      }
      return
    }
    if (scene !== 'quiet') {
      const timer = window.setTimeout(
        () => show('quiet'),
        scene === 'hello' ? 10000 : 5500,
      )
      return () => window.clearTimeout(timer)
    }
    const timer = window.setTimeout(
      () => {
        if (!pressRef.current && !tapRef.current)
          show(document.hasFocus() && Math.random() < 0.55 ? 'idle' : 'sleep')
      },
      45000 + Math.random() * 45000,
    )
    return () => window.clearTimeout(timer)
  }, [speech, scene, moving, fault, reading, inviting])

  function begin(e: PointerEvent<HTMLButtonElement>) {
    if (locked || e.button !== 0 || !e.isPrimary) return
    window.clearTimeout(hoverRef.current)
    e.currentTarget.setPointerCapture(e.pointerId)
    squeeze(e.currentTarget)
    sound.prepare()
    const bounds = e.currentTarget.getBoundingClientRect()
    const p = {
      button: e.currentTarget,
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      dx: e.clientX - bounds.left,
      dy: e.clientY - bounds.top,
      left: dock.left,
      drag: false,
      held: false,
    }
    pressRef.current = p
    holdRef.current = window.setTimeout(() => {
      if (pressRef.current === p && !p.drag && !invitationActiveRef.current) {
        p.held = true
        sound.play()
        if (!fault) show('pat')
      }
    }, 550)
  }
  function move(e: PointerEvent<HTMLButtonElement>) {
    const p = pressRef.current
    if (!p || p.id !== e.pointerId) return
    const nextX = clamp(e.clientX - p.dx, 12, right)
    const nextY = clamp(e.clientY - p.dy, 54, 54 + range)
    const offset = nextX + size / 2 - width / 2
    // Keep the current direction in a narrow band around the midpoint.
    const left = Math.abs(offset) < 12 ? p.left : offset < 0
    if (!p.drag) {
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < 4) return
      p.held = false
      window.clearTimeout(holdRef.current)
      show('quiet')
    }
    rootRef.current?.style.setProperty(
      '--rw-position',
      `translate3d(${nextX}px, ${nextY}px, 0)`,
    )
    if (!p.drag || left !== p.left) {
      p.drag = true
      p.left = left
      setMoving(left ? 'left' : 'right')
    }
  }
  function tap(pointer: boolean) {
    if (!fault) countTap()
    if (invitationActiveRef.current) {
      if (fault) show('status')
      return
    }
    sound.play()
    if (fault) show('status')
    else if (scene === 'sleep') show('wake')
    // Roll before the double-click check so both taps count.
    else if (Math.random() < 1 / 80) show('secret')
    else if (!pointer) show('chat')
    else if (tapRef.current) show('happy')
    else tapRef.current = window.setTimeout(() => show('chat'), 230)
  }

  function end(e: PointerEvent<HTMLButtonElement>) {
    const p = pressRef.current
    if (!p || p.id !== e.pointerId) return
    pressRef.current = null
    release(e.currentTarget)
    window.clearTimeout(holdRef.current)
    setMoving(null)
    if (e.type !== 'pointerup' || p.held) return
    if (p.drag) {
      const pos = e.clientX - p.dx
      setDock({
        left: pos + size / 2 < width / 2,
        y: clamp((e.clientY - p.dy - 54) / range, 0, 1),
      })
      if (fault) return
      show(pos < 5 || pos > right + 7 ? 'edge' : 'drag')
      return
    }
    tap(true)
  }

  return createPortal(
    <div
      ref={rootRef}
      className={[
        'rw-pet',
        dock.left ? 'rw-left' : '',
        moving ? 'rw-moving' : '',
        choice === 'phone' && facingLeft ? 'rw-flipped' : '',
        fault ? 'rw-fault' : '',
        info ? 'rw-info' : '',
        'rw-' + scene,
      ].join(' ')}
      style={{
        transform: `translate3d(${x}px, ${y}px, 0)`,
        width: size,
        height: size,
      }}
    >
      <button
        type="button"
        className="rw-girl"
        disabled={locked}
        aria-label={
          fault
            ? '莉莉子，查看异常提示'
            : '莉莉子，单击聊天，双击庆祝，长按摸头，右键查看当前线路'
        }
        onPointerDown={begin}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
        onPointerEnter={(e) => {
          if (!locked) sound.prepare()
          if (
            !locked &&
            !inviting &&
            !fault &&
            e.pointerType === 'mouse' &&
            scene === 'quiet' &&
            !pressRef.current &&
            Date.now() - lastHoverRef.current > 20000
          ) {
            hoverRef.current = window.setTimeout(() => {
              lastHoverRef.current = Date.now()
              show('hover')
            }, 800)
          }
        }}
        onPointerLeave={() => window.clearTimeout(hoverRef.current)}
        onContextMenu={(e) => {
          e.preventDefault()
          if (!locked && !pressRef.current && !fault) show('status')
        }}
        onClick={(e) => {
          if (!locked && e.detail === 0) {
            squeeze(e.currentTarget)
            release(e.currentTarget)
            tap(false)
          }
        }}
        onKeyDown={(e) => {
          if (!locked && !fault && e.key === 'ArrowDown') {
            e.preventDefault()
            show('status')
          }
        }}
      >
        <picture>
          {portrait === head && (
            <source media="(prefers-reduced-motion: reduce)" srcSet={still} />
          )}
          <img draggable={false} src={portrait} alt="莉莉子" />
        </picture>
        {scene === 'sleep' && <span aria-hidden="true">Z z z</span>}
      </button>
      {fault
        ? !moving &&
          scene === 'status' && (
            <div
              className="rw-pop rw-report"
              data-reading={reading || undefined}
              onPointerEnter={() => setReading(true)}
              onPointerLeave={() => setReading(false)}
              style={{ top: clamp(size / 2, 177 - y, height - 145 - y) }}
            >
              <div role={info ? 'status' : 'alert'}>
                <strong>{fault.title}</strong>
                <small>检测提示</small>
                <p>{fault.detail}</p>
                <p className="rw-action">{fault.action}</p>
              </div>
              <details>
                <summary>详细一点</summary>
                <div className="rw-technical">
                  {incident && (
                    <div className="rw-meta">
                      <time dateTime={new Date(incident.at).toISOString()}>
                        {new Date(incident.at).toLocaleTimeString('zh-CN', {
                          hour12: false,
                        })}{' '}
                        检测到
                      </time>
                      {incident.code && <code>{incident.code}</code>}
                      {incident.context && <span>{incident.context}</span>}
                    </div>
                  )}
                  <p>{fault.technical}</p>
                </div>
                <p>{fault.hint}</p>
              </details>
              <button onClick={dismiss ?? (() => show('quiet'))}>知道了</button>
            </div>
          )
        : text && (
            <button
              type="button"
              className="rw-pop"
              style={{
                top: clamp(
                  size * 0.4,
                  Math.min(160, height / 2) - y,
                  height - Math.min(160, height / 2) - y,
                ),
              }}
              aria-live="polite"
              onClick={() => show('quiet')}
            >
              <span className="rw-message">
                {scene === 'status' ? (
                  '__demo' in window ? (
                    '演示模式下无法读取线路'
                  ) : (
                    <LiveLine key={lineRequest} />
                  )
                ) : (
                  text
                )}
              </span>
            </button>
          )}
    </div>,
    document.body,
  )
}
