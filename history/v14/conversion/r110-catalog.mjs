// r110 원자료와 필드별 근거는 web-contract.md에 기록한다.
export const release = '110';
export const packSha256 = '07ec6a31bdc56c87c43d2a0fbac647ab683d31ca54c2b121ea3db45dfbd4d543';

export const heroes = [
  { id: "estea", name: "에스테아", attackType: "물리 / 근거리", aspect: "strife" },
  { id: "ruri", name: "천루리", attackType: "마법 / 원거리", aspect: "psionic" },
  { id: "chloe", name: "클로에", attackType: "물리 / 원거리", aspect: "nature" },
  { id: "narang", name: "묘나랑", attackType: "물리 / 소환수", aspect: "nature" },
  { id: "rozelin", name: "로젤린", attackType: "마법 / 원거리", aspect: "holy" },
  { id: "moyongseol", name: "모용설", attackType: "물리 / 근접", aspect: "element" },
  { id: "historie", name: "히스토리에", attackType: "마법 / 원거리", aspect: "psionic" },
  { id: "yuri", name: "천유리", attackType: "물리 / 근거리", aspect: "strife" },
  { id: "seodohee", name: "서도희", attackType: "물리 / 근거리", aspect: "element" },
  { id: "dangnarin", name: "당나린", attackType: "마법 / 원거리", aspect: "nature" },
  { id: "baekriyeon", name: "백리연", attackType: "물리 / 근거리", aspect: "strife" },
  { id: "ophelia", name: "오필리아", attackType: "마법 / 소환수", aspect: "holy" },
  { id: "citrina", name: "시트리나", attackType: "물리 / 원거리", aspect: "element" },
  { id: "cecilia", name: "세실리아", attackType: "물리 / 근거리", aspect: "holy" },
  { id: "elise", name: "엘리제", attackType: "마법 / 근거리", aspect: "psionic" },
  { id: "noah", name: "노아", attackType: "물리 / 근거리", aspect: "strife" },
  { id: "suu", name: "스우", attackType: "마법 / 원거리", aspect: "element" },
  { id: "eliarnes", name: "엘리아르네스", attackType: "물리 / 근거리", aspect: "strife" },
  { id: "yuhaneul", name: "유하늘", attackType: "물리 / 근거리", aspect: "element" },
  { id: "lulu", name: "루루", attackType: "마법 / 원거리", aspect: "psionic" },
  { id: "pina", name: "피나", attackType: "마법 / 원거리", aspect: "nature" },
  { id: "luna", name: "루나", attackType: "마법 / 근거리", aspect: "holy" },
  { id: "batty", name: "배티", attackType: "물리 / 원거리", aspect: "psionic" },
];

export const worldBosses = [
  { id: "wb_vargon", name: "이능의 초월자 바르곤", aspect: "psionic", strong: ["nature", "holy"], weak: ["strife", "element"] },
  { id: "wb_zephyr", name: "자연의 초월자 제피르", aspect: "nature", strong: ["holy", "strife"], weak: ["element", "psionic"] },
  { id: "wb_aurel", name: "신성의 초월자 아우렐", aspect: "holy", strong: ["strife", "element"], weak: ["psionic", "nature"] },
  { id: "wb_valkar", name: "투쟁의 초월자 발카르", aspect: "strife", strong: ["element", "psionic"], weak: ["nature", "holy"] },
  { id: "wb_pyrion", name: "원소의 초월자 피리온", aspect: "element", strong: ["psionic", "nature"], weak: ["holy", "strife"] },
];

export const worldBossSteps = ["평온 / 일반", "평온 / 어려움", "평온 / 악몽", "왜곡 / 일반", "왜곡 / 어려움", "왜곡 / 악몽", "왜곡 / 지옥", "왜곡 / 불가능"];
export const riftBosses = [
  { id: "rift_bear", name: "소풍 도둑 한입곰" },
  { id: "rift_boots", name: "발자국 도둑 한켤레" },
  { id: "rift_clam", name: "짝입 진주조개" },
  { id: "rift_dundun", name: "쌍종엄니 둔둔" },
  { id: "rift_fox", name: "아홉폭 부채여우" },
  { id: "rift_heron", name: "병목왜가리" },
  { id: "rift_hoop", name: "외바퀴 곡예사 굴렁쇠" },
  { id: "rift_jaedan", name: "가윗달 재단사" },
  { id: "rift_nest", name: "빈가지 둥지지기" },
  { id: "rift_scale", name: "갈기저울 한눈금" },
  { id: "rift_soin", name: "등짐 우체국장 소인" },
  { id: "rift_tarae", name: "팽이손 타래" },
];
export const riftBossIds = riftBosses.map(boss => boss.id);

// 강화 전 일반 장비 부옵션. 비율 범위는 화면에 쓰는 % 숫자다.
export const affixes = {
  phys_flat: { family: "attackFlat", name: "물리 공격력", stat: "phys_atk", mode: "flat", slots: ["weapon", "helmet", "gloves", "accessory"] },
  mag_flat: { family: "attackFlat", name: "마법 공격력", stat: "mag_atk", mode: "flat", slots: ["weapon", "helmet", "gloves", "accessory"] },
  phys_pct: { family: "attackPct", name: "물리 공격력 %", stat: "phys_atk", mode: "pct", slots: ["weapon", "gloves", "accessory", "helmet", "armor", "boots"], baseRangePctByTier: [[5.0, 8.0], [7.5, 12.25], [10.0, 16.5], [12.5, 20.75], [15.0, 25.0]] },
  mag_pct: { family: "attackPct", name: "마법 공격력 %", stat: "mag_atk", mode: "pct", slots: ["weapon", "helmet", "armor", "gloves", "boots", "accessory"], baseRangePctByTier: [[5.0, 8.0], [7.5, 12.25], [10.0, 16.5], [12.5, 20.75], [15.0, 25.0]] },
  atk_speed: { family: "attackSpeed", name: "공격 속도", stat: "atk_speed", mode: "pct", slots: ["weapon", "gloves", "accessory", "armor"], baseRangePctByTier: [[4.0, 10.0], [6.75, 13.75], [9.5, 17.5], [12.25, 21.25], [15.0, 25.0]] },
  crit_chance: { family: "critChance", name: "치명타 확률", stat: "crit_chance", mode: "flat", slots: ["weapon", "gloves", "accessory"], baseRangePctByTier: [[2.0, 5.0], [3.5, 6.75], [5.0, 8.5], [6.5, 10.25], [8.0, 12.0]] },
  crit_dmg: { family: "critDamage", name: "치명타 피해", stat: "crit_mult", mode: "flat", slots: ["weapon", "gloves", "accessory"], baseRangePctByTier: [[4.0, 8.0], [5.5, 11.0], [7.0, 14.0], [8.5, 17.0], [10.0, 20.0]] },
  boss_dmg: { family: "bossDamage", name: "보스 대상 피해", stat: "boss_dmg", mode: "flat", slots: ["weapon", "accessory", "boots"], baseRangePctByTier: [[4.0, 10.0], [5.5, 12.5], [7.0, 15.0], [8.5, 17.5], [10.0, 20.0]] },
  elite_dmg: { family: "eliteDamage", name: "엘리트 몬스터 대상 피해", stat: "elite_dmg", mode: "flat", slots: ["weapon", "accessory", "boots"], baseRangePctByTier: [[4.0, 10.0], [5.5, 12.5], [7.0, 15.0], [8.5, 17.5], [10.0, 20.0]] },
  asp_dmg_strife: { family: "aspectDamage", name: "투쟁 피해 증가", stat: "asp_dmg_strife", mode: "flat", slots: ["weapon", "gloves", "accessory"], baseRangePctByTier: [[4.0, 8.0], [5.5, 11.0], [7.0, 14.0], [8.5, 17.0], [10.0, 20.0]] },
  asp_dmg_element: { family: "aspectDamage", name: "원소 피해 증가", stat: "asp_dmg_element", mode: "flat", slots: ["weapon", "gloves", "accessory"], baseRangePctByTier: [[4.0, 8.0], [5.5, 11.0], [7.0, 14.0], [8.5, 17.0], [10.0, 20.0]] },
  asp_dmg_nature: { family: "aspectDamage", name: "자연 피해 증가", stat: "asp_dmg_nature", mode: "flat", slots: ["weapon", "gloves", "accessory"], baseRangePctByTier: [[4.0, 8.0], [5.5, 11.0], [7.0, 14.0], [8.5, 17.0], [10.0, 20.0]] },
  asp_dmg_holy: { family: "aspectDamage", name: "신성 피해 증가", stat: "asp_dmg_holy", mode: "flat", slots: ["weapon", "gloves", "accessory"], baseRangePctByTier: [[4.0, 8.0], [5.5, 11.0], [7.0, 14.0], [8.5, 17.0], [10.0, 20.0]] },
  asp_dmg_psionic: { family: "aspectDamage", name: "이능 피해 증가", stat: "asp_dmg_psionic", mode: "flat", slots: ["weapon", "gloves", "accessory"], baseRangePctByTier: [[4.0, 8.0], [5.5, 11.0], [7.0, 14.0], [8.5, 17.0], [10.0, 20.0]] },
  asp_dmg_all: { family: "aspectDamage", name: "모든 특성 피해 증가", stat: "asp_dmg_all", mode: "flat", slots: ["weapon", "gloves", "accessory"], baseRangePctByTier: [[2.0, 4.0], [2.75, 5.5], [3.5, 7.0], [4.25, 8.5], [5.0, 10.0]] },
};
