window.SOS_MATCHUPS = {
  "patch": "r108",
  "traits": ["자연", "원소", "신성", "이능", "투쟁"],
  "bosses": [
    { "name": "소풍 도둑 한입곰", "weak": ["이능"], "strong": ["자연"] },
    { "name": "발자국 도둑 한켤레", "weak": ["신성"], "strong": ["이능"] },
    { "name": "짝입 진주조개", "weak": ["자연"], "strong": ["원소"] },
    { "name": "쌍종엄니 둔둔", "weak": ["자연"], "strong": ["신성"] },
    { "name": "아홉폭 부채여우", "weak": ["신성"], "strong": ["이능"] },
    { "name": "병목왜가리", "weak": ["투쟁"], "strong": ["자연"] },
    { "name": "외바퀴 곡예사 굴렁쇠", "weak": ["이능"], "strong": ["투쟁"] },
    { "name": "가윗달 재단사", "weak": ["투쟁"], "strong": ["원소"] },
    { "name": "빈가지 둥지지기", "weak": ["원소"], "strong": ["자연"] },
    { "name": "갈기저울 한눈금", "weak": ["이능"], "strong": ["신성"] },
    { "name": "등짐 우체국장 소인", "weak": ["원소"], "strong": ["투쟁"] },
    { "name": "팽이손 타래", "weak": ["원소"], "strong": ["투쟁"] }
  ],
  "legend": {
    "description": "공격하는 동료의 특성을 보스의 약점·강점과 비교합니다. 배율은 그 동료가 보스에게 주는 피해에 적용됩니다.",
    "weak": { "label": "약점 일치", "multiplier": 1.30, "change": "+30%" },
    "strong": { "label": "강점 일치", "multiplier": 0.70, "change": "−30%" },
    "neutral": { "label": "그 밖의 특성", "multiplier": 1.00, "change": "0%" }
  },
  "sources": [
    { "title": "복셀피아 v1.06.0 공식 배포 공지", "location": "r108 release.signed.json → payloadBase64 → notes", "scope": "특성 명칭과 약점·강점 피해 보정" },
    { "title": "복셀피아 r108 공식 게임 패키지", "location": "Voxelpia.pck · res://scripts/combat/aspect_table.gdc · res://scripts/combat/aspect.gdc", "scope": "대균열 보스별 강점·약점과 피해 배율" },
    { "title": "복셀피아 r108 대균열 조합과 보스 상성", "location": "복셀피아_r108_대균열_조합과_보스_상성", "scope": "보스 12종의 한국어 이름, 도감 순서와 상성 대조" }
  ]
};
