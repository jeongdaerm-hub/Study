/**
 * 질문 속 응급 신호: AI 답을 기다리지 않고 바로 '지금 병원' 안내를 먼저 보여 줌
 *  (AI 가 응급을 낮게 보는 일이 연구로 보고돼서, 앱이 먼저 잡음. 진단 아님)
 */
export interface RedFlag {
  key: string;
  message: string;
}

const RULES: { key: string; re: RegExp; message: string }[] = [
  { key: 'urine', re: /(소변|오줌|쉬).{0,12}(안\s*나|못\s*[보누]|안\s*봐|안\s*봄|안\s*싸|힘[을만]?\s*주)|화장실.{0,10}(들락|자주\s*가).{0,10}(안\s*나|조금|찔끔)/, message: '소변을 못 보는 건 응급일 수 있어요. 특히 수컷 고양이는 바로 병원에 연락하세요.' },
  { key: 'breath', re: /(숨|호흡).{0,10}(못|힘들|가쁘|헐떡|이상)|입\s*(을\s*)?벌리고\s*숨|혀.{0,6}(파랗|보라)/, message: '숨쉬기 힘들어 보이면 응급이에요. 바로 동물병원(밤이면 24시 병원)에 연락하세요.' },
  { key: 'seizure', re: /경련|발작|쓰러|의식.{0,6}(없|흐)|축\s*늘어/, message: '경련·쓰러짐은 응급이에요. 바로 동물병원에 연락하세요.' },
  { key: 'toxin', re: /(백합|초콜릿|자일리톨|포도|건포도|양파|마늘|부동액|쥐약|사람\s*약|타이레놀|아세트아미노펜|진통제|세제|살충제).{0,15}(먹|삼키|핥|씹)/, message: '독이 될 수 있는 걸 먹었으면 증상이 없어도 바로 병원에 연락하세요. 먹은 것·양·시간을 알려 주세요.' },
  { key: 'blood', re: /피.{0,6}(토|섞인\s*설사|설사|를?\s*토)|혈변.{0,6}(많|계속)|피를?\s*많이/, message: '피를 토하거나 피 섞인 설사가 이어지면 바로 병원에 연락하세요.' },
  { key: 'trauma', re: /(떨어졌|추락|차에\s*치|교통사고|물렸)/, message: '사고를 당했으면 겉으로 괜찮아 보여도 병원에서 확인해 주세요.' },
];

/** 종에 따라 바뀌는 응급 안내 (강아지: 수컷은 결석으로 요도가 막힐 수 있음, Merck 수의 매뉴얼) */
const DOG_MESSAGE: Record<string, string> = { urine: '소변을 못 보는 건 응급일 수 있어요. 특히 수컷 강아지는 결석으로 막히기도 해서 바로 병원에 연락하세요.' };

export function detectRedFlags(question: string, species?: 'dog' | 'cat' | 'other'): RedFlag[] {
  const q = (question ?? '').replace(/\s+/g, ' ');
  return RULES.filter((r) => r.re.test(q)).map(({ key, message }) => ({ key, message: (species === 'dog' && DOG_MESSAGE[key]) || message }));
}
