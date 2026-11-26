/** Copy owned by the Quote interaction plugin. */

/** Quote plugin dictionary namespace. */
export const NS = 'messageQuotes'

/** Simplified Chinese dictionary and key source. */
export const zh = {
  'quote.add': '引用文本',
  'quote.annotate': '批注',
  'quote.sideChat': '侧边追问',
}

/** Supported Quote interaction copy keys. */
export type MessageQuotesKey = keyof typeof zh

/** English dictionary. */
export const en: Record<MessageQuotesKey, string> = {
  'quote.add': 'Quote text',
  'quote.annotate': 'Annotate',
  'quote.sideChat': 'Ask in side chat',
}

/** Japanese dictionary. */
export const ja = {
  'quote.add': 'テキストを引用',
  'quote.annotate': '注釈',
  'quote.sideChat': 'サイドチャットで質問',
} satisfies Record<MessageQuotesKey, string>

/** Spanish dictionary, checked against the English keys. */
export const es = {
  'quote.add': 'Texto de cotización',
  'quote.annotate': 'Anotar',
  'quote.sideChat': 'Preguntar en chat lateral',
} satisfies Record<keyof typeof en, string>

/** French dictionary, checked against the English keys. */
export const fr = {
  'quote.add': 'Texte de citation',
  'quote.annotate': 'Annoter',
  'quote.sideChat': 'Demander dans le chat latéral',
} satisfies Record<keyof typeof en, string>

/** German dictionary, checked against the English keys. */
export const de = {
  'quote.add': 'Zitattext',
  'quote.annotate': 'Anmerken',
  'quote.sideChat': 'Im Seitenchat fragen',
} satisfies Record<keyof typeof en, string>

/** Russian dictionary, checked against the English keys. */
export const ru = {
  'quote.add': 'Текст цитаты',
  'quote.annotate': 'Заметка',
  'quote.sideChat': 'Спросить в боковом чате',
} satisfies Record<keyof typeof en, string>

/** Portuguese dictionary, checked against the English keys. */
export const pt = {
  'quote.add': 'Citação de texto',
  'quote.annotate': 'Anotar',
  'quote.sideChat': 'Perguntar no chat lateral',
} satisfies Record<keyof typeof en, string>
