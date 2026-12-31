import smile from './widget-art/phone-smile.png'
import phoneWink from './widget-art/phone-wink.png'
import phone from './widget-art/phone.png'

const solar: Record<string, string> = {
  '1/1': '新年快乐！\n今年的第一句「在吗」留给你。',
  '2/14': '情人节快乐。\n巧克力给你，盒子上的丝带归我。',
  '4/1': '今天不捉弄你了。\n……愚人节快乐！',
  '5/1': '劳动节快乐！\n今天可以心安理得地摸鱼啦。',
  '6/1': '儿童节快乐！\n大朋友也可以领糖，手伸出来。',
  '10/1': '国庆快乐！\n出去玩的话，记得拍照给我看。',
  '12/24': '平安夜，分你半个苹果。\n我挑了脆的那种。',
  '12/25': '圣诞快乐！\n我的礼物藏在你屏幕哪个角呀？',
  '12/31': '今年快结束啦。\n谢谢你给我留了个小角落。',
}

const lunar: Record<string, string> = {
  '1/1': '过年好呀！\n我先给你拜个年，红包随意。嘿嘿。',
  '1/15': '元宵节快乐！\n花生馅和芝麻馅，你挑一个。',
  '5/5': '端午安康。\n粽子我剥好啦，趁热吃。',
  '7/7': '七夕快乐！\n今晚要不要一起找找牛郎星？',
  '8/15': '中秋快乐！\n月饼分你一半，蛋黄也分你一半。',
}

const nights = [
  '还在忙呀？\n记得眨眨眼，喝口水。',
  '要是困了，就先存个档吧。\n明天我还在这儿。',
  '睡不着呀？\n那我陪你安静地待一会儿。',
  '忙完这一点就去睡吧。\n剩下的，明天再想也行。',
]

// WebView2's ICU can miss a new moon by a day (e.g. 2027-02-06).
// Gregorian MMDD from ChineseLunisolarCalendar, skipping intercalary months.
const lunarKeys = ['1/1', '1/15', '5/5', '7/7', '8/15']
const festivalDates: Record<number, number[]> = {
  2025: [129, 212, 531, 829, 1006],
  2026: [217, 303, 619, 819, 925],
  2027: [206, 220, 609, 808, 915],
  2028: [126, 209, 528, 826, 1003],
  2029: [213, 227, 616, 816, 922],
  2030: [203, 217, 605, 805, 912],
  2031: [123, 206, 624, 824, 1001],
  2032: [211, 225, 612, 812, 919],
  2033: [131, 214, 601, 801, 908],
  2034: [219, 305, 620, 820, 927],
  2035: [208, 222, 610, 810, 916],
  2036: [128, 211, 530, 828, 1004],
  2037: [215, 301, 618, 817, 924],
  2038: [204, 218, 607, 807, 913],
  2039: [124, 207, 527, 826, 1002],
  2040: [212, 226, 614, 814, 920],
}

function lunarKey(date: Date) {
  const dates = festivalDates[date.getFullYear()]
  if (dates) {
    const index = dates.indexOf((date.getMonth() + 1) * 100 + date.getDate())
    return lunarKeys[index] ?? ''
  }
  try {
    const calendar = new Intl.DateTimeFormat('en-u-ca-chinese', {
      month: 'numeric',
      day: 'numeric',
    })
    if (calendar.resolvedOptions().calendar === 'chinese')
      return calendar.format(date)
  } catch {
    // Keep solar greetings available on systems without lunar calendar data.
  }
  return ''
}

function holidays(now: Date) {
  const tomorrow = new Date(now)
  tomorrow.setDate(now.getDate() + 1)
  return [
    solar[now.getMonth() + 1 + '/' + now.getDate()],
    lunarKey(tomorrow) === '1/1'
      ? '除夕快乐！\n年夜饭里你最盼着哪道菜呀？'
      : lunar[lunarKey(now)],
  ]
}

export const holidayPeekKey = 'verge.ririko.holidayPeek.day'

export function holidayGreeting(now = new Date()) {
  const greetings = holidays(now).filter(Boolean)
  if (!greetings.length) return
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].join('/')
  const text =
    greetings.length === 1
      ? greetings[0]
      : greetings.map((line) => line.split('\n')[0]).join('\n')
  return { day, text }
}

export function takeGreeting(
  ordinaryCount: number,
  previous: string | undefined,
  now = new Date(),
) {
  const options: { text: string; portrait: string }[] = []
  function add(text: string, portrait: string) {
    if (text && text !== previous) options.push({ text, portrait })
  }

  for (const text of holidays(now)) add(text, smile)
  const hour = now.getHours()
  if (hour >= 23 || hour < 5) {
    for (const text of nights) add(text, phone)
  } else if (now.getDay() === 4) {
    add('疯狂星期四，V我50！\n……算了，分我一块鸡翅也行。', phoneWink)
  }

  // Each eligible greeting has two slots for every ordinary line's one.
  if (!options.length) return
  const slot = Math.floor(Math.random() * (ordinaryCount + 2 * options.length))
  if (slot < ordinaryCount) return
  return options[Math.floor((slot - ordinaryCount) / 2)]
}
