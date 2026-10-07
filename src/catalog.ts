export const COLORS = ['#548fcd', '#50a898', '#9c86c8', '#d39b5b', '#cd7f8b', '#778598'];
export const MODEL_KEYS = ['afm','profilometer','ftir','hall','semiconductor','logic','wet-organic','wet-acid','aligner-1','aligner-2','spin','dicing','rtp','asher','furnace','maskless','ald','microscope','digital-microscope','analyzer','table','monitor-table','wardrobe','cabinet'] as const;
export type ModelKey = typeof MODEL_KEYS[number];
export type Preset = {
  name:string; width:number; depth:number; height:number; color:string; category:'장비'|'가구';
  modelKey:ModelKey; manufacturer?:string; page?:number; photo?:number; utility?:string;
  preferredRoom?:'big'|'small'; heightNote?:string; estimatedFootprint?:boolean; dimensionStatus?:string; dimensionSources?:{title:string;url:string}[]; previousDimensions?:[number,number,number]; retractedFootprint?:[number,number]; retractedHeight?:number;
};
const equipment=(name:string,width:number,depth:number,height:number,modelKey:ModelKey,manufacturer:string,page:number,photo:number,preferredRoom:'big'|'small',utility:string,heightNote='사진의 전면·측면 비율에서 추정한 높이입니다.'):Preset=>({name,width,depth,height,modelKey,manufacturer,page,photo,preferredRoom,utility,heightNote,category:'장비',color:COLORS[preferredRoom==='big'?3:0]});
const BASE_PRESETS:Preset[]=[
  equipment('AFM',230,100,175,'afm','파크시스템',1,0,'small','220 V · 작업대 포함','작업대 약 80cm + 방음 케이스 약 95cm로 추정했습니다.'),
  equipment('표면단차 측정기',126,50,135,'profilometer','KLA',1,1,'small','220 V · CDA · 제진대 포함','제진대 약 75cm + 측정기 약 60cm로 추정했습니다.'),
  equipment('FT-IR',100,64.6,80,'ftir','JASCO',2,2,'small','220 V · 후면 공간 30cm 필요'),
  equipment('온도가변형 홀 효과 측정기',45,64.6,70,'hall','INSTEC',2,3,'small','220 V · CDA'),
  equipment('반도체 소자 분석장치',50,50,45,'semiconductor','KEYSIGHT',3,4,'small','220 V'),
  equipment('Logic Analyzer',50,50,40,'logic','KEYSIGHT',3,5,'small','220 V'),
  equipment('습식세정장치 (유기)',240,112,210,'wet-organic','CSY',5,8,'big','220 V · CDA · N₂ · DI · 배기'),
  equipment('습식세정장치 (산)',240,112,210,'wet-acid','트라이테크',5,9,'big','220 V 3상 · 배기 · N₂ · DI'),
  equipment('Mask Aligner 1',110,110,155,'aligner-1','프로윈',6,10,'big','220 V · CDA','사진의 작업대와 광학 타워 비율로 추정했습니다.'),
  equipment('Mask Aligner 2',110,110,160,'aligner-2','프로윈',6,11,'big','220 V · CDA'),
  equipment('스핀코터',50,50,48,'spin','제조사 미표기',7,12,'big','220 V'),
  equipment('Dicing Saw',60,80,167,'dicing','DISCO · DAD3221',7,13,'big','380 V 3상 · CDA · DI · 배기','제공된 60 × 80cm와 사진의 본체·상부 구조 비율로 높이 약 167cm를 추정했습니다.'),
  equipment('RTP',102,120,120,'rtp','울텍',8,14,'big','380 V 3상 · 배기 · N₂ · O₂ · H₂+N₂ · CDA'),
  equipment('PR asher',150,150,220,'asher','펨토사이언스',8,15,'big','380 V 3상 · N₂ · O₂ · CDA','전면 사진의 랙과 원형 챔버 비율에 원근을 고려한 추정값입니다.'),
  equipment('Tube Furnace',240,75,140,'furnace','제조사 미표기',9,16,'big','380 V 3상 · 배기 · N₂ · O₂ · H₂+N₂ · CDA','작업대 약 80cm + 수평 튜브 가열부 약 60cm로 추정했습니다.'),
  equipment('Maskless Aligner',80,90,60,'maskless','HEIDELBERG · µMLA',9,17,'big','220 V · CDA','제공된 80 × 90cm와 사진의 본체 비율로 높이 약 60cm를 추정했습니다.'),
  equipment('ALD',180,80,210,'ald','나인솔',10,18,'big','380 V 3상 · 배기 · N₂ · O₂ · CDA','하부 캐비닛, 공정 모듈, 상부 후드의 비율로 추정했습니다.'),
  equipment('광학현미경',30,30,55,'microscope','올림푸스',10,19,'big','220 V'),
  {name:'디지털 현미경',width:44.6,depth:15.3,height:45,color:COLORS[0],category:'장비',modelKey:'digital-microscope'},
  {name:'유전율 분석기',width:45,depth:30,height:35,color:COLORS[1],category:'장비',modelKey:'analyzer'},
  {name:'신호원 분석기',width:46.2,depth:50.4,height:35,color:COLORS[3],category:'장비',modelKey:'analyzer'},
  {name:'신호 / 스펙트럼 분석기',width:45,depth:30,height:35,color:COLORS[2],category:'장비',modelKey:'analyzer'},
  {name:'통합 모니터 테이블',width:126,depth:50,height:120,color:COLORS[5],category:'가구',modelKey:'monitor-table',estimatedFootprint:true},
  ...[[100,100],[120,80],[160,80]].map(([width,depth]):Preset=>({name:`작업대 ${width} × ${depth}`,width,depth,height:80,color:COLORS[5],category:'가구',modelKey:'table'})),
  {name:'옷장',width:130,depth:50,height:190,color:COLORS[5],category:'가구',modelKey:'wardrobe',estimatedFootprint:true},
  {name:'소모품 보관함',width:50,depth:150,height:180,color:COLORS[1],category:'가구',modelKey:'cabinet',estimatedFootprint:true},
];
// Every catalog item was reviewed against the supplied photos and available public
// documentation. A similar model is never marked as a confirmed installed unit.
const sources={
  park:{title:'Park NX10 치수 도면 (동일 제품군 참고)',url:'https://www.parksystems.com/content/dam/marketing/marketing-materials/product/afm/nx10/brochure/english/ParkNX10_250120E08_A4.pdf'},
  kla:{title:'KLA D-Series 사용자 설명서 §2',url:'https://www.epfl.ch/research/facilities/cmi/wp-content/uploads/2020/06/D-Series_User_Manual.pdf'},
  jasco:{title:'JASCO IRT-5200 시스템 치수 · 18쪽',url:'https://jasco.com.br/newsletters/FTIR-bebidas.pdf'},
  instec:{title:'INSTEC Hall 측정 장치 구성',url:'https://instec.com/HE/242.html'},
  keysight:{title:'Keysight B1500A 제원 · 43쪽',url:'https://www.keysight.com/content/dam/keysight/en/doc/ungate/data-sheets/5989-2785.pdf'},
  logic:{title:'Keysight 16902B 서비스 설명서 · 13쪽',url:'https://www.keysight.com.cn/cn/zh/assets/9018-01826/service-manuals/9018-01826.pdf'},
  csy:{title:'CSY 맞춤 제작 Wet Station',url:'https://csyeng.co.kr/wetstation'},
  prowin:{title:'KAIST 보유 PROWIN M100T (비교용)',url:'https://www.nqfab.kr/equipment-info/view/id/8'},
  spin:{title:'UNIST JD Tech JSP6D 장비 자료 (비교용)',url:'https://ucrf.unist.ac.kr/wp-admin/admin-ajax.php?action=jbh_go_download&postid=2682'},
  disco:{title:'DISCO DAD3221 제조사 제원',url:'https://www.disco.co.jp/eg/products/dicer/dad3221.html'},
  rtp:{title:'ULTECH REAL RTP 제조사 브로슈어',url:'https://img1.17img.cn/17img/files/202211/attachment/edd2754d-11b0-4f0b-a5df-d8b1a100a93f.pdf'},
  femto:{title:'Femto Science COGRADE 본체 제원',url:'https://femtoscience.co.kr/en/?page_id=927'},
  mla:{title:'Heidelberg µMLA 제조사 제원',url:'https://heidelberg-instruments.com/product/%CE%BCmla/'},
  olympus:{title:'Olympus BX51 치수 도면 (동일 제품군 참고)',url:'https://www.olympusconfocal.com/brochures/pdfs/bx51.pdf'},
};
// Public references describe comparable models; supplied footprints and photo
// proportions remain authoritative for this lab's catalog dimensions.
const referenceSources:Partial<Record<ModelKey,Preset['dimensionSources']>>={
  afm:[sources.park],profilometer:[sources.kla],ftir:[sources.jasco],hall:[sources.instec],
  semiconductor:[sources.keysight],logic:[sources.logic],'wet-organic':[sources.csy],
  'aligner-1':[sources.prowin],'aligner-2':[sources.prowin],spin:[sources.spin],
  dicing:[sources.disco],rtp:[sources.rtp],asher:[sources.femto],maskless:[sources.mla],microscope:[sources.olympus],
};
const RETRACTED_HEIGHTS:Partial<Record<ModelKey,number>>={profilometer:100.4,ftir:74.9,semiconductor:33,logic:28.813,spin:35,asher:100,maskless:53};
const RETRACTED_FOOTPRINTS:Partial<Record<ModelKey,[number,number]>>={ftir:[98.6,69.5],semiconductor:[42,57.5],logic:[44.113,56.433],dicing:[49,87],asher:[60,61.5],maskless:[64,84],microscope:[31.75,41.5]};
export const PRESETS:Preset[]=BASE_PRESETS.map(p=>({
  ...p,retractedFootprint:RETRACTED_FOOTPRINTS[p.modelKey],retractedHeight:RETRACTED_HEIGHTS[p.modelKey],
  previousDimensions:[p.width,p.depth,p.height],dimensionStatus:p.category==='가구'?'도면 크기 / 높이 추정':'원본 가로·세로 / 사진 추정 높이',
  heightNote:p.category==='가구'?'도면/입력 크기와 일반 작업대·보관함 높이를 사용한 계획용 블록입니다.':p.page?`제공된 가로 ${p.width}cm · 세로 ${p.depth}cm를 기준으로 사진에서 높이 약 ${p.height}cm를 추정했습니다. ${p.heightNote}`:'기존 도면의 가로·세로를 유지하고 장비의 일반적인 비율로 높이를 추정했습니다.',
  dimensionSources:referenceSources[p.modelKey],
}));
export const PDF_EQUIPMENT=PRESETS.filter(p=>p.page);
export const photoUrl=(n:number)=>`/equipment/photo-${String(n).padStart(3,'0')}.jpg`;
