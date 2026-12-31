import type { NetworkDiagnosis } from '@/services/bindings'

export const fields = ['route', 'dns', 'core', 'proxy', 'tun', 'line'] as const
export type Field = (typeof fields)[number] | 'interrupted'
export type Diagnosis = NetworkDiagnosis | null

export interface ReviewAction {
  label: string
  run?: () => void
}
export interface Review {
  steps: ReturnType<typeof explain>
  actions: ReviewAction[]
}

export const notices = {
  unclassified: {
    title: '未知错误',
    detail: '哎呀，刚才那一步没成功，我还没看出是哪儿出了问题。',
    action: '你可以记下现在的时间和刚才做的操作。',
    technical:
      '已收到错误事件，但没有匹配到已知故障类型。可按时间在日志里定位原始记录。',
    hint: '对照这个时间找找日志。发给别人之前，记得遮住订阅链接、令牌和个人信息。',
  },
  route: {
    title: '没找到 IPv4 路由',
    detail: '这台电脑暂时不知道该从哪儿发出 IPv4 请求。IPv6 可能还能用。',
    action: '先看看 Wi-Fi 或网线连好了没。',
    technical:
      '本机 IPv4 路由选择检查未通过。此项不发送测试数据，也不检查 IPv6。',
    hint: '如果你只用 IPv6，可以打开支持 IPv6 的网站试试。',
  },
  interrupted: {
    title: '诊断中断了',
    detail: '咦，我没收到完整的报告，还看不出网络哪里有问题。',
    action: '你可以等一会儿，再点一次「一键诊断」。',
    technical: '一键诊断未返回完整结果，无法区分本机网络、内核或远端错误。',
    hint: '如果每次都中断，看看刚才诊断时的应用日志。',
  },
  zero: {
    title: '混合代理端口是 0',
    detail: '内核有回应，但这个端口现在没法用来测线路。',
    action: '你可以去设置里核对一下混合代理端口。',
    technical: '混合代理端口（mixed-port）为 0，无法通过该端口发起线路测试。',
    hint: '如果你单独用了 HTTP 或 SOCKS 端口，看看应用里填的端口号对不对。',
  },
  core: {
    title: '内核没回应',
    detail: '我还没读到 Mihomo 的状态，它可能还在启动。',
    action: '你可以先看看内核有没有在运行。',
    technical:
      '未能读取 Mihomo 基础配置。接口超时或请求失败均可能触发，不能据此认定进程已退出。',
    hint: '刚打开 Verge 的话，稍等一会儿再试。还是没回应，就看看内核启动日志。',
  },
  dns: {
    title: 'DNS 解析失败了',
    detail: '我没查到测试域名对应的地址，有些网站可能打不开。',
    action: '你可以换两个网站试试，看能不能打开。',
    technical: '本机解析 cp.cloudflare.com 失败或超过 3 秒未返回结果。',
    hint: '如果好几个域名都查不到地址，再看看系统用的 DNS 服务器能不能连上。',
  },
  localDns: {
    title: '本机 DNS 没查到地址',
    detail: '走代理能访问测试网站，电脑自己却查不到它的地址。',
    action: '你可以用不走代理的应用打开网页试试。',
    technical:
      '系统 DNS 查询未成功，但通过代理访问测试地址返回 HTTP 204，且确认经过代理节点。',
    hint: '代理和电脑可能用着不同的 DNS。直连也打不开的话，先检查系统的 DNS 设置。',
  },
  timeout: {
    title: '这条线路超时了',
    detail: '等了 6 秒，测试还没跑完。光凭这一次，还不能确定节点坏了。',
    action: '你可以去代理页，测测其他节点的延迟。',
    technical:
      '通过本机混合端口访问 Cloudflare 并确认出口的流程超过 6 秒，未取得完整结果。',
    hint: '如果全都超时了，先看看本地网络，再试试路由追踪。',
  },
  failed: {
    title: '代理请求没成功',
    detail: '这次没能通过本机代理连上目标。',
    action: '你可以先核对代理端口和选中的节点。',
    technical: '通过本机混合端口发起 HTTPS 测试失败，未取得有效的 HTTP 响应。',
    hint: '如果只有一个网站打不开，去连接页看看它走了哪条规则、哪个节点。',
  },
  unexpected: {
    title: '网站返回的内容不对',
    detail: '收到回复了，可跟预期的不一样。这个网络可能得先登录。',
    action: '你看看电脑有没有弹出网络登录提示。',
    technical:
      'Cloudflare 的 generate_204 测试返回了非 204 状态码，可能涉及网络登录页或重定向。',
    hint: '如果不用登录，去连接页看看请求有没有被转到别的地址。',
  },
  direct: {
    info: true,
    title: '这次走了直连',
    detail: '网站打开了，不过这次没经过代理，所以还没测到节点。',
    action: '你可以去连接页看看它匹配了哪条规则。',
    technical:
      '测试返回 HTTP 204，但连接记录显示走了 DIRECT。此次测试未验证代理节点。',
    hint: '本来就想直连的话，保持这样就好。想测节点，可以去代理页测延迟。',
  },
  unknown: {
    info: true,
    title: '还没看出走的哪条线',
    detail: '网站能打开，但我没找到足够的记录来确认出口。',
    action: '你可以打开连接页，再访问一次这个网站。',
    technical:
      '测试返回 HTTP 204，但无法确认出口。不能据此判断是直连还是代理。',
    hint: '找到刚才那条连接，看看它经过了哪个策略组。',
  },
}

export function priorityIssue(
  r: Diagnosis,
): { field: Field; notice: typeof notices.route } | null {
  if (!r) return { field: 'interrupted', notice: notices.interrupted }
  if (!r.route) return { field: 'route', notice: notices.route }
  if (!r.port)
    return { field: 'core', notice: r.port === 0 ? notices.zero : notices.core }
  if (!r.dns)
    return {
      field: 'dns',
      notice: r.remote === 'verified' ? notices.localDns : notices.dns,
    }
  if (
    r.remote === 'timeout' ||
    r.remote === 'unexpected' ||
    r.remote === 'failed'
  )
    return { field: 'line', notice: notices[r.remote] }
  if (!['verified', 'direct', 'unknown', 'skipped'].includes(r.remote))
    return { field: 'line', notice: notices.unclassified }
  return null
}

export function needsHelp(r: Diagnosis) {
  return priorityIssue(r) !== null
}

export function explain(r: Diagnosis) {
  const steps: {
    id: string
    portrait: string
    text: string
    target: string | null
    action: string | null
    route: string
  }[] = []
  function say(
    field: Field | null,
    portrait: string,
    text: string,
    action: string | null = null,
  ) {
    steps.push({
      id: 'report.' + steps.length,
      route: '/settings',
      target: field ? 'report.' + field : null,
      portrait,
      text,
      action,
    })
  }
  const issue = priorityIssue(r)
  if (issue) {
    const { field, notice } = issue
    say(
      field,
      'B_2806',
      notice.title + '。' + notice.detail + '\n' + notice.action,
      '还能怎么查？',
    )
    say(field, 'A_2958', notice.hint)
    if (r && !r.port && r.route && !r.dns)
      say('dns', 'B_2793', notices.dns.detail + notices.dns.action)
    if (r && !r.route && !r.dns)
      say(
        'dns',
        'B_2793',
        '域名解析也失败了。等本地网络恢复后再测一次，暂时不用改 DNS。',
      )
    if (r && !r.route && !r.port)
      say(
        'core',
        'B_2793',
        r.port === 0 ? notices.zero.detail : notices.core.detail,
      )
  } else if (r) {
    if (r.remote === 'verified')
      say(
        'line',
        'B_2819',
        '通啦，这次确实走了代理。如果只有一个应用连不上，你可以去连接页看看它走的哪条线。',
      )
    else if (r.remote === 'direct' || r.remote === 'unknown') {
      const notice = notices[r.remote]
      say('line', 'B_2791', notice.detail + notice.action)
    } else
      say(
        'line',
        'B_2793',
        r.remote === 'skipped'
          ? '这次还没测到代理线路，节点能不能用还得再看看。'
          : '这次的测试结果我没看明白，你可以等一会儿再试。',
      )

    if (r.proxy === 'other')
      say(
        'proxy',
        'A_2958',
        '系统代理指向别处。要是你有意交给别的程序处理，就保持原样吧。',
      )
    else if (r.proxy === 'off' && r.tun === false)
      say(
        'proxy',
        'B_2793',
        '系统代理和虚拟网卡都没开。测试会自己找代理端口，普通应用却不一定会。看看应用里有没有单独设置代理。',
      )
    else if (r.proxy === 'unknown')
      say('proxy', 'A_2958', '系统代理的指向没读到。只凭这个，还不能说它关着。')
    else if (r.tun === true)
      say(
        'tun',
        'B_2791',
        '虚拟网卡已经开着啦。想看某个应用有没有走代理，还是得看它自己的连接记录。',
      )
    else if (r.tun === false)
      say('tun', 'B_2804', '虚拟网卡未开启。仅使用系统代理时，可以保持现状。')
    else
      say('tun', 'A_2958', '虚拟网卡这次没读到状态。咱们先别把它当成关闭了。')
  }
  say(
    null,
    'B_2791',
    '可以继续排查，也可以返回报告查看各项结果。',
    '选择下一步',
  )
  return steps
}

export function suggestions(
  r: Diagnosis,
): ('trace' | 'nodes' | 'connections' | 'retry')[] {
  if (
    !r ||
    !r.route ||
    !r.port ||
    !r.dns ||
    r.remote === 'unexpected' ||
    r.remote === 'skipped' ||
    priorityIssue(r)?.notice === notices.unclassified
  )
    return ['retry']
  if (r.remote === 'timeout' || r.remote === 'failed')
    return ['trace', 'nodes', 'retry']
  return ['connections', 'retry']
}
