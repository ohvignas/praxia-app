import {
  anyCase,
  ARTICLE_BASE,
  ARTICLE_QUERY_MAX_CHARS,
  type ArticleIdentity,
  buildLegalCitationSearchQuery,
  CANONICAL_BY_KEY,
  CODE_ALTERNATION,
  DASH,
  LATIN_SUFFIX,
  normalizeArticleRef,
  titleKey,
} from "./legal-citation-link";
import { isAmbiguousArticle, isLetteredArticle } from "./lettered-articles";

/**
 * Lecture d'une référence d'article dans une phrase. Principe : liste de ce qui est PERMIS. Un article ne s'ouvre que si
 * - le code et le numéro entier sont compris (« Code …, art. N » ou « article N du Code … ») ;
 * - ce qui les touche, avant et après, figure dans une liste courte (ponctuation, « selon l' », « prévoit », « al. 2 »…) ;
 * - rien, dans la phrase ni dans le titre qui la précède, ne parle d'une autre version ou d'un autre droit.
 * Tout le reste n'ouvre rien, et l'écran le dit. Les lettres d'un nom ne partent jamais : seul le numéro reconnu est envoyé.
 */
export type CitationStatus =
  /** Reconnue entièrement : elle s'ouvre. */
  | "open"
  /** Le texte dit lui-même qu'il s'agit d'un texte ancien. */
  | "former"
  /** Une autre version que l'actuelle est peut-être visée. */
  | "version"
  /** Autre doute : suite ou voisinage non reconnus. */
  | "check";

export interface CitationReading {
  start: number;
  end: number;
  status: CitationStatus;
  /** Présent seulement si `status` vaut « open ». */
  article?: ArticleIdentity;
  /** Plusieurs articles cités ensemble (« L1 à L5 », « 1240 et 1241 ») : seul le premier s'ouvre. */
  first?: true;
}

/* Toutes les répétitions sont bornées : le temps de lecture reste proportionnel à la longueur du texte. */
const H = "[^\\S\\r\\n]";
const WORD_START = "(?<![\\p{L}\\p{N}_])";
const WORD_END = "(?![\\p{L}\\p{N}_])";
const ART = `(?:${anyCase("articles")}|${anyCase("article")}|${anyCase("art")}\\.?)`;
const LETTERS = "(?:[A-Z]{1,2}|Z[A-Z]{2})";
const ROMAN = "(?:I{1,3}|IV|VI{0,3}|IX|XI{0,3}|XIV|XV)";
const ORDINAL = "(?:er|ère|nde?|e|è?me)";

/** Abréviations usuelles d'un code. Lues ici seulement : la requête envoyée porte toujours le titre officiel. */
const ABBREVIATIONS: Readonly<Record<string, string>> = { "c.civ.": "Code civil", "c.trav.": "Code du travail", cpc: "Code de procédure civile", cgi: "Code général des impôts" };
const ABBREVIATION = `C\\.${H}?(?:civ|trav)\\.|CPC|CGI`;
const CODE = `${CODE_ALTERNATION}|${ABBREVIATION}`;

/** Numéro d'un AUTRE article, cité à la suite : reconnu, jamais envoyé. */
const OTHER_NUM = `${ARTICLE_BASE}(?:${H}{1,2}(?:${LATIN_SUFFIX}|${LETTERS})${WORD_END}){0,3}(?![\\p{L}\\p{N}_°º]|${DASH}|[./]\\p{N})`;
/** Subdivision de l'article (« , al. 2 », « II bis », « 1° et 2° », « a) ») : l'article reste le même. */
const PARAGRAPH =
  `(?:,?${H}{0,3}(?:` +
  `(?:al\\.|alinéas?|§|paragraphes?)${H}{0,2}\\d{1,2}${ORDINAL}?${WORD_END}(?:${H}(?:et|à)${H}\\d{1,2}${WORD_END})?` +
  `|\\d{1,2}${ORDINAL}${H}{1,2}alinéa${WORD_END}` +
  `|\\d{1,2}(?:-\\d{1,2})?${H}?[°º](?:,?${H}(?:et${H}|à${H})?\\d{1,2}${H}?[°º]){0,4}(?![\\p{L}\\p{N}])` +
  `|[a-z]\\))` +
  `|(?:,${H}{0,3}|${H}{1,3}|${DASH})${ROMAN}(?:${H}(?:bis|ter|quater|[A-D]))?(?![\\p{L}\\p{N}_'’&/@]|${DASH}))`;
const OTHER_ARTICLES = `(?:${H}{0,3}(?:[,;]|et|à|au)${H}{0,3}${OTHER_NUM}){1,12}`;
/** « 1240 (ancien 1382) », « 1103 (ancien article 1134, alinéa 1er) » : l'ancien numéro d'un article actuel. */
const FORMER_NUMBER = `(?:${H}{0,3}\\((?:anc\\.|anciens?|anciennement)${H}{1,3}(?:${ART}${H}{0,3})?${OTHER_NUM}(?:${PARAGRAPH}){0,2}(?:${OTHER_ARTICLES})?\\)|,${H}{1,3}ancien(?:nement)?${H}{1,3}(?:${ART}${H}{0,3})?${OTHER_NUM})`;

const AND_NEXT = `${H}{1,3}et${H}(?:suivants|suiv\\.|s\\.)`;
const AFTER_NUMBER = `(?:${PARAGRAPH}){0,3}(?:${OTHER_ARTICLES})?(?:${AND_NEXT})?(?:${FORMER_NUMBER})?`;
const AFTER_ANY =
  `(?:${AND_NEXT})?` +
  `(?:${H}{0,3}\\[\\d{1,3}(?:,${H}?\\d{1,3}){0,5}\\]){0,5}` +
  `(?:,?${H}{1,3}dans${H}(?:sa|leur)${H}(?:rédaction|version)${H}(?:actuelle|en${H}vigueur)(?=${H}{0,3}(?:$|[.,;)])))?`;

const words = (list: string): string => `(?:${list.trim().split(/\s+/).map((w) => w.replace(/_/g, "\\s{1,3}").replace(/'/g, "['’]").replace(/\./g, "\\.")).join("|")})`;
/** Ce que fait un article, au présent. */
const VERB = words(`
  prévoit prévoient dispose disposent impose imposent fixe fixent énonce énoncent précise précisent permet permettent autorise
  autorisent interdit interdisent oblige obligent exige exigent protège protègent définit définissent encadre encadrent organise
  organisent limite limitent plafonne ouvre ouvrent donne donnent accorde accordent confère garantit garantissent sanctionne
  sanctionnent punit punissent réprime répriment pose posent consacre reconnaît rappelle rappellent indique indiquent vise visent
  concerne concernent régit régissent détermine déterminent établit établissent institue instaure rend rendent soumet subordonne
  réserve exclut excluent admet offre offrent traite renvoie énumère s'applique s'appliquent ne peut peuvent doit doivent constitue
  constituent suppose implique n'impose n'exige n'interdit n'autorise n'ouvre n'exclut n'admet n'oblige n'est_pas
  est_applicable sont_applicables est_clair est_d'ordre_public est_pertinent est_central est_la_base
  est_utile est_déterminant est_le_texte est_le_fondement est_le_bon annule annulent répartit met figure mérite complète couvre suffit`);
const THEN = `${VERB}${WORD_END}`;
const DETERMINER = "(?:l['’]|(?:le|la|les|un|une|des|tout|toute|tous|chaque|ce|cet|cette|ces|son|sa|ses|votre|notre|leur)\\s{1,3}(?!\\d))";
const NOUN = words("délai barème principe obligation responsabilité définition procédure sanction nullité indemnité prescription motif preuve rupture faute licenciement");
/** Suite permise, une fois la référence et ses subdivisions lues. */
const AFTER_OK = [
  "\\s{0,20}$",
  `${H}{0,3}[)\\]»”"](?=\\s{0,20}$|\\s{0,3}[.,;:!?…)\\]»”"[]|\\s{1,3}\\p{L})`,
  `${H}{0,3}[.!?…](?=\\s|$|[)\\]»”"]|\\p{Lu}\\p{Ll})`,
  `${H}{0,3}[;:](?=\\s|$)`,
  `${H}{1,3}[–—-]${H}{1,3}(?=\\p{L}{2}|c['’])`,
  `${H}{0,3}\\n\\s{0,3}(?=[-*•]\\s{1,3}(?!\\d)|\\p{Lu}\\p{Ll}|${ART}\\s)`,
  `,\\s{1,3}(?:${DETERMINER}|(?:qui\\s{1,3})?${THEN}|sous\\s{1,3}réserve${WORD_END}|sur\\s{1,3}|en\\s{1,3}fonction${WORD_END}|est\\s{1,3}une?${WORD_END}|(?:que|il|elle|ils|elles|on|vous|car|mais|lorsque|si|afin|pour|selon|sauf|notamment|ainsi|puis)${WORD_END}|lorsqu['’]|qu['’]|(?:et\\s{1,3})?(?:${DETERMINER})?${ART}\\s|M\\.|Mme|Me${WORD_END})`,
  `\\s{1,3}(?:${THEN}|qui\\s{1,3}${THEN}|(?:que|pour|afin|car|lorsque|si|selon|contre|concernant|sur|mais|relatifs?|relatives?)${WORD_END}(?!\\s{1,3}\\d)|lorsqu['’]|qu['’])`,
  `\\s{1,3}et\\s{1,3}(?:${ART}\\s|de\\s{1,3}l['’]${ART}\\s|${DETERMINER}|par\\s|non\\s|${OTHER_NUM})`,
  `${H}{1,3}\\(${NOUN}${WORD_END}`,
].join("|");
/**
 * Suite permise après une lettre (« Code général des impôts, art. 209 B ») : plus courte, car « B » peut être une personne. Ni
 * nom propre, ni verbe dont une personne serait le sujet.
 */
const ARTICLE_VERB = words(`
  prévoit dispose impose fixe énonce précise permet interdit définit encadre limite plafonne ouvre organise régit institue
  instaure s'applique concerne vise exonère`);
const SENTENCE_START = "(?:(?:Le|La|Les|Il|Elle|Ils|Elles|Ce|Cet|Cette|Ces|Un|Une|Des|En|Pour|Si|Selon|Voir|Son|Sa|Ses|Toutefois|Cependant|Ainsi)(?!\\p{L})|L['’])";
const AFTER_LETTER_OK = [
  "\\s{0,20}$",
  `${H}{0,3}[)\\]»”"](?=\\s{0,20}$|\\s{0,3}[.,;:!?…)\\]»”"[]|\\s{1,3}\\p{L})`,
  `${H}{0,3}\\.(?=\\s{0,20}$|\\s{1,3}${SENTENCE_START})`,
  `${H}{0,3}[;:](?=\\s{1,3}(?:${DETERMINER}|${SENTENCE_START})|\\s{0,20}$)`,
  `${H}{1,3}[–—-]${H}{1,3}(?=${DETERMINER})`,
  `,\\s{1,3}(?:qui\\s{1,3}${ARTICLE_VERB}${WORD_END}|(?:et\\s{1,3})?(?:l['’])?${ART}\\s)`,
  `\\s{1,3}(?:qui\\s{1,3})?${ARTICLE_VERB}${WORD_END}`,
  `\\s{1,3}et\\s{1,3}(?:l['’])?${ART}\\s`,
].join("|");
/** Autre référence complète à la suite (« Code civil, art. 1240, Code du travail, art. L1 »). */
const NEXT_DIRECT = `\\s{0,3},?\\s{1,3}(?:${CODE})\\s{0,3},?\\s{0,3}${ART}\\s{0,3}${ARTICLE_BASE}`;

const OPENING = `(?:^|[,:;(«“"\\[]|(?<!${WORD_START}\\p{Lu})[.!?…]|(?:^|\\s)[–—•*-]|\\n)\\s{0,3}`;
/** Mot qui introduit « l'article » ou « article ». */
const INTRO = words(`
  selon voir vu cf. et que sur par à aux si car mais donc dont comme notamment suivant contre avec d'après invoque invoquent
  invoquer vise visant visent cite citer applique appliquer respecte respecter viole méconnaît rappelle consulter consultez lire lisez
  relire retenir est sont puis où voyez ouvrez citez suit suivre dans`);
const INTRO_START = words("Selon Cf. D'après Que Comme Par Sur Suivant Consultez Lisez Voyez Ouvrez Citez Contre Et Mais Car Si");
const NOUN_OF = words(`
  application vertu sens titre fondement termes dispositions visa base lecture violation méconnaissance respect conditions champ
  bénéfice effets régime cadre délai barème exigences prescriptions texte lettre portée objet rappel abattement plafond mécanisme garantie
  terrain regard résulte résultent relève relèvent découle découlent ressort dépend`);
/** Ce qui peut précéder « article N du Code … ». */
const BEFORE_INVERSE = [
  `${OPENING}(?:[Ll]['’]|[Ll]es\\s{1,3})?`,
  `${WORD_START}${anyCase("v")}(?:oir|u|\\.)\\s{1,3}(?:l['’]|les\\s{1,3})?`,
  `${WORD_START}(?:${INTRO}|${INTRO_START})\\s{1,3}(?:l['’]|les\\s{1,3})?`,
  `${WORD_START}qu['’]`,
  `(?:${NOUN_OF}|(?:alinéa|al\\.|paragraphe|§)\\s{1,3}\\d{1,2}|\\d{1,2}\\s?°|${WORD_START}[IVX]{1,5})\\s{1,3}(?:combinée?\\s{1,3})?(?:de\\s{1,3}l['’]|des\\s{1,3}|d['’])`,
].join("|");
/** Ce qui peut précéder « Code …, art. N ». */
const BEFORE_DIRECT = `${OPENING}(?:[Ll]e\\s{1,3})?|${WORD_START}(?:[Vv]u|[Vv]oir|[Ss]elon|[Cc]f\\.|[Vv]\\.|et|le|du|au)\\s{1,3}`;

/**
 * Second contrôle, sur la phrase entière : mots qui annoncent une autre version. Un mot de trop n'ouvre rien ; un mot qui
 * manque ne suffit pas à ouvrir, le voisinage immédiat doit déjà être permis.
 */
const OTHER_VERSION = [
  "ancien(?:ne|nement|nes|s)?(?!\\p{L})|anc\\.|ex[\\s-]|abrog|abolie?s?(?!\\p{L})|antérieur|réform|époque|autrefois|jadis|naguère|longtemps|histori|napoléon",
  "(?:rédaction|version)s?(?!\\p{L})(?!\\s{1,3}(?:du\\s{1,3}contrat|de\\s{1,3}la\\s{1,3}lettre|des\\s{1,3}conclusions))|vigueur|empire|originel|d['’]origine(?!\\s{1,3}(?:non\\s{1,3})?professionnelle)|(?:texte|forme|teneur)\\s{1,3}(?:initial|primiti|précéd|d['’]alors)",
  "deven(?:ue?s?|ant|ir)(?!\\p{L})|devient|désormais|dorénavant|aujourd|actuel|remplac(?:ée?s?|e|ent|ant|era)(?!\\p{L})|substitu|supprimée?s?(?!\\p{L})|transférée?s?(?!\\p{L})|déplacée?s?(?!\\p{L})|repris(?!\\p{L})|succéd",
  "modifi(?:ée?s?|e|ent)\\s{1,3}(?:par|en|depuis|le)(?!\\p{L})|(?:re)?codifi|codification|renuméro|numérotation|refonte|refond|réécri|remani|périmée?s?(?!\\p{L})|caduc(?!it)|obsolète|désuet|révolu|disparu|inconstitutionnel|censur",
  "nouve(?:au|l|lle|aux|lles)\\s{1,3}(?:article|code|texte|numéro|droit|régime|§)|nouveau(?=\\s{0,3}(?:$|[)\\],.;]))|futur(?!um)|à\\s{1,3}venir|projet\\s{1,3}de|proposition\\s{1,3}de\\s{1,3}loi|entrer(?:a|ont)(?!\\p{L})",
  "issue?s?\\s{1,3}(?:de\\s{1,3}la\\s{1,3}(?:loi|réforme)|de\\s{1,3}l['’]ordonnance|du\\s{1,3}décret|des\\s{1,3}ordonnances)|correspond\\p{L}*\\s{1,3}(?:à\\s{1,3}l['’]|au\\s{1,3}\\d)",
  "avant(?!\\p{L})(?!\\s{1,3}(?:tout|une?|la\\s{1,3}(?:mise|signature|rupture|vente)|de\\s|d['’]))(?!\\p{L})|jusqu['’](?:au\\s{1,3}\\d|en\\s|à\\s{1,3}(?:la\\s{1,3}(?:loi|date)|l['’](?:ordonnance|entrée)|son|sa)(?!\\p{L}))|alors\\s{1,3}(?:applicable|en\\s)|date\\s{1,3}des\\s{1,3}faits|en\\s{1,3}ce\\s{1,3}temps|promulg|(?:ne\\s|n['’])[^.;,]{1,30}\\splus(?!\\p{L})(?!\\s{1,3}(?:d[eu]|que|tard|loin|favorable))",
  "applicables?\\s{1,3}(?:à\\s{1,3}(?:la\\s{1,3}(?:date|cause)|l['’]e|cette|compter)|au\\s{1,3}(?:litige|jour|moment|\\d)|aux\\s{1,3}(?:faits|contrats|instances)|avant|jusqu|depuis|lors|en\\s{1,3}\\d|du\\s{1,3}\\d)",
].join("|");
/** Passé, ou année : dans la phrase seulement (un titre « Litige de 2015 » ne dit rien de la version). */
const PAST =
  "(?:1[6-9]|20)\\d\\d(?!\\p{N}|\\s?(?:€|euros?|salari|heures|personnes|m²))|fut(?!\\p{L})|furent" +
  "|(?!\\p{L}*(?:rait|raient|fait|sait|lait|souhait)(?!\\p{L}))\\p{L}{2,20}(?:ait|aient)(?!\\p{L})";
const OTHER_LAW = [
  // Pays et leurs adjectifs (liste ISO ; les départements d'outre-mer où les codes s'appliquent n'y sont pas).
  "afghan|albanais|albanie|algéri|alleman|allemagne|américain|andorr|angola|anglais|angleterre|antigua|argentin|arménie|australi|autrich|azerba|bahamas|bahreï|banglad|barbad|belg|belize|bénin|bermud|bhout|biélorus|birman|bolivi|bosni|botswan|brésil|britanni|brunei|bulgar|burkin|burund",
  "cambodg|camerou|canad|cap-ver|centrafric|chili|chin(?:e|ois)|chypr|colombi|comor(?:es|ien)|congo|coré(?:e|en)(?!\\p{L}{3})|costa\\s|côte\\s{1,3}d['’]ivoire|croat|cuba|curaçao|danemark|danois|djibout|dominicain|écoss|égypt|émirat|équateur|équatorien|érythr|espagn|eston|états-unis|éthiop|fidji|finland",
  "gabon|gambi|géorgi|ghan[aé]|gibraltar|grec(?:s|que|ques)?(?!\\p{L})|grèce|groenland|guatém|guatem|guernes|guiné|guyana|haït|helvét|hondur|hong|irland|island|inde(?!\\p{L})|indien|indonés|irak|iran|israél|israël|itali|ivoir|jamaï|japon|jersey|jordani|kazakh|keny|kirghi|koweï|kosov|laos|lesotho|lettoni|letton|liban|libéri|liberi|liby|liechten|lituani|louisian|luxemb",
  "macao|macédo|madagas|malgach|malaisi|malawi|maldiv|mali(?:en|enne)?s?(?!\\p{L})|malt(?:e|ais)(?!\\p{L}{3})|maroc|mauric(?:e|ien)|mauritan|mexi|micronés|moldav|monaco|monégas|mongol|monténég|mozambi|namibi|népal|nicarag|niger|nigéri|norvèg|norvég|nouvelle-zél|néo-|oman(?!\\p{L})|ougand|ouzbek|ouzbék|pakist|palesti|panam|papou|paragua|pays-bas|néerland|holland|pérou|péruv|philippin|polon|pologn|portoric|porto\\s{1,3}rico|portug",
  "qatar|québ|roumai|roumanie|royaume-uni|russ|rwand|salvador|samoa|saint-marin|saoud|sénégal|serb|seychel|sierra|singap|slovaq|slovén|somali|soudan|sri\\s|suède|suédois|suiss|surinam|syri|tadjik|taïwan|tanzani|tchad|tchèq|tchéq|thaï|timor|togo|tonga|trinité-|tunis|turc|turqu|turkmèn|ukrain|uruguay|vanuatu|vatican|venezu|vénézu|vietnam|viêt|yémen|zamb|zélande|zimbab|ohada|sarroi|catalan|génév|genèv|bruxell|wallon|flamand",
  "(?:droit|code|loi|législation|juge|cour|tribunal|jurisprudence)\\s{1,3}(?:(?:civil|pénal|commercial)e?\\s{1,3})?(?!français)\\p{L}{2,12}(?:ais|aise|ois|oise|ien|ienne|éen|éenne)(?!\\p{L})",
  "européen|communautaire|l['’]union(?!\\p{L})|(?:droit|code|pays|loi|législation)s?\\s{1,3}(?:étranger|comparé|local)|mayotte|mahor|calédoni|polynés|wallis|saint-pierre-et|saint-barth|alsac|mosell|outre-mer|ultramar|maritime(?!\\p{L})|annexes?(?!\\p{L})|ann\\.",
].join("|");

/* eslint-disable security/detect-non-literal-regexp -- motifs construits à partir des listes fermées ci-dessus */
const re = (source: string, flags = "u"): RegExp => new RegExp(source, flags);
const ART_RE = re(`${WORD_START}(${ART})${H}{0,3}(?=[LRDAlrda\\d])`, "gu");
const CODE_RE = re(`${WORD_START}(${CODE})${WORD_END}`, "gu");
const BASE_RE = re(`${ARTICLE_BASE}(?![\\p{L}\\p{N}_]|${DASH})`, "uy");
/** Nombre suivi de « ° » : « 39-1-5° » du CGI vise le 5° du 1 de l'article 39 ; ailleurs, « 1231-1° » reste ambigu. */
const DEGREE_RE = re(`${H}?[°º](?![\\p{L}\\p{N}])`, "uy");
const TOKEN_RE = re(`${H}{1,3}(${LATIN_SUFFIX}(?:${DASH}\\d{1,2})?|${LETTERS}|[a-z])(?![\\p{L}\\p{N}_'’&/@]|${DASH})`, "uy");
const DIRECT_SEP_RE = re(`(?:\\s{0,3},\\s{0,3}${ART}|\\s{1,3}(?:[(–—]${H}{0,3})?${ART}|${H}{0,3}·${H}{0,3}(?:${anyCase("article")})?)${H}{0,3}`, "uy");
/** « 1240 du Code civil », « 1240 du C. civ. » ou, sans virgule ni retour à la ligne, « 1240 C. civ. ». */
const OF_CODE_RE = re(`(${AFTER_NUMBER})(?:,?\\s{1,3}${anyCase("du")}\\s{1,3}(${CODE})|${H}{1,3}(${ABBREVIATION}))${WORD_END}`, "uy");
const AFTER_NUMBER_RE = re(AFTER_NUMBER, "uy");
const AFTER_CODE_RE = re(`(?:${PARAGRAPH}){0,3}(?:${FORMER_NUMBER})?`, "uy");
const AFTER_ANY_RE = re(AFTER_ANY, "uy");
const AFTER_OK_RE = re(`(?:${AFTER_OK}|${NEXT_DIRECT})`, "uy");
const AFTER_LETTER_OK_RE = re(`(?:${AFTER_LETTER_OK})`, "uy");
const BEFORE_INVERSE_RE = re(`(?:${BEFORE_INVERSE})$`);
const BEFORE_DIRECT_RE = re(`(?:${BEFORE_DIRECT})$`);
const AFTER_NUMBER_COMMA_RE = re(`\\d(?:${H}{1,2}\\p{L}{1,12}){0,3}\\s{0,3},\\s{0,3}$`);
const HAS_OTHERS_RE = re(`${OTHER_ARTICLES}|${AND_NEXT}`);
const OTHER_VERSION_RE = re(`${WORD_START}(?:${OTHER_VERSION})`, "iu");
const PAST_RE = re(`(?<![\\p{L}\\p{N}_.-])(?:${PAST})`, "iu");
const OTHER_LAW_RE = re(`${WORD_START}(?:${OTHER_LAW})`, "iu");
/** « Au Vanuatu, … », « En Irlande … » : un lieu en tête de phrase peut annoncer un autre droit. */
const PLACE_RE = /(?:^|[.,;:(]\s{0,3})(?:[Ee]n|[Aa]ux?|[ÀAà])\s{1,3}(?!France|Paris)\p{Lu}\p{Ll}+/u;
const KNOWN_REFERENCE_RE = re(`${WORD_START}${ART}${H}{0,3}${OTHER_NUM}(?:${OTHER_ARTICLES})?|${WORD_START}(?:${CODE})${WORD_END}`, "gu");
const FORMER_BEFORE_RE = re(
  `${WORD_START}(?:(?:${anyCase("ancien")}(?:ne)?s?|${anyCase("anc")}\\.|${anyCase("ex")})[\\s-]{1,3}(?:(?:rédaction|version|texte|numérotation)\\s{1,3}(?:de\\s{1,3}l['’]|du\\s{1,3}|des\\s{1,3}))?` +
    `|(?:rédaction|version)\\s{1,3}(?:antérieure|ancienne)\\s{1,3}(?:de\\s{1,3}l['’]|du\\s{1,3}|des\\s{1,3}))$`,
);
/** Suivi d'un numéro (« (ancien article 1134) »), « ancien » parle de cet autre numéro, pas de l'article cité. */
const FORMER_AFTER_RE = re(
  `^[\\s,(\\[*_–—-]{1,6}(?:(?:dans\\s{1,3})?(?:(?:sa|son|la|leur|l['’])\\s{0,3})?(?:(?:rédaction|version|texte)\\s{1,3})?(?:(?:ancien(?:ne)?s?(?!\\p{L})|anc\\.)(?!${H}{1,3}(?:${ART}${H}{0,3})?${ARTICLE_BASE})|antérieure?s?(?!\\p{L}))|devenue?s?(?!\\p{L}))`,
  "iu",
);
/** « article 1382 (devenu 1240) du Code civil » : jamais ouvert, lu seulement pour le dire. */
const VERSION_INSIDE_RE = re(`([^.;\\n]{1,120}?)\\s{1,3}(?:du\\s{1,3}|de\\s{1,3}l['’]${anyCase("ancien")}\\s{1,3})(?:${CODE})${WORD_END}`, "uy");
const ANOTHER_TEXT_RE = re(`${WORD_START}(?:${ART}${H}{0,3}${ARTICLE_BASE}|contrat|convention|${anyCase("code")})`);
/* eslint-enable security/detect-non-literal-regexp */

function at(regexp: RegExp, text: string, index: number): RegExpExecArray | null {
  regexp.lastIndex = index;
  return regexp.exec(text);
}

/** Longueur de phrase examinée de chaque côté, puis débord sur les phrases voisines (« … art. 1382. Ce texte est abrogé. »). */
const SENTENCE_CHARS = 400;
const NEIGHBOUR_CHARS = 60;
/** Fin de phrase : jamais après une initiale ni une abréviation (« art. », « anc. », « M. »). */
const SENTENCE_END = /(?<!(?<!\p{L})(?:\p{L}|art|al|anc|ann|cf|civ|trav|soc|com|crim|cass|ch|mme|mlle|mm|me|dr|obs|réf|suiv|n))[.!?…]\s/giu;

function around(text: string, start: number, end: number): { sentence: string; neighbours: string } {
  const before = text.slice(Math.max(0, start - SENTENCE_CHARS), start);
  const after = text.slice(end, end + SENTENCE_CHARS);
  const from = [...before.matchAll(SENTENCE_END)].reduce((_, m) => m.index + m[0].length, 0);
  const to = [...after.matchAll(SENTENCE_END)][0]?.index ?? after.length;
  return {
    sentence: `${before.slice(from)} § ${after.slice(0, to)}`,
    neighbours: `${before.slice(Math.max(0, from - NEIGHBOUR_CHARS), from)} § ${after.slice(to, to + NEIGHBOUR_CHARS)}`,
  };
}

/** « Aujourd'hui, l'article … » : l'article actuel, s'il n'est rien dit d'autre. */
const NOWADAYS = /(?<=^\s{0,3})(?:Aujourd['’]hui|Actuellement)(?=,?\s{1,3}(?:[Ll]['’])?\s{0,3}§)/u;

const withoutReferences = (text: string): string => text.replace(KNOWN_REFERENCE_RE, " § ");

function doubt(sentence: string, context: string): "version" | "check" | null {
  if (OTHER_VERSION_RE.test(sentence) || OTHER_VERSION_RE.test(context) || PAST_RE.test(sentence)) return "version";
  return OTHER_LAW_RE.test(sentence) || OTHER_LAW_RE.test(context) || PLACE_RE.test(sentence) ? "check" : null;
}

/** Codes fiscaux : toute lettre peut y être un suffixe quand elle est prise entre le numéro et « du Code ». */
const LETTERED_CODES = new Set(["Code général des impôts", "Livre des procédures fiscales", "Code des douanes"]);

interface NumberReading {
  ref: string;
  end: number;
  /** Lettre écrite en capitale, prise entre le numéro et « du Code … » : sûrement un suffixe. */
  letter: "none" | "upper" | "lower";
}

/** Lectures possibles du numéro placé en `index`, de la plus longue (tous les suffixes) à la plus courte. */
function readNumber(text: string, index: number): NumberReading[] {
  const base = at(BASE_RE, text, index);
  if (!base) return [];
  const readings: NumberReading[] = [{ ref: normalizeArticleRef(base[0]), end: index + base[0].length, letter: "none" }];
  for (let i = 0; i < 4; i++) {
    const last = readings[0]!;
    const token = at(TOKEN_RE, text, last.end);
    if (!token) break;
    const word = token[1]!;
    const single = /^[a-z]$/.test(word);
    const isLetter = single || (/^[A-Z]{1,3}$/.test(word) && !/^(?:BIS|TER)$/.test(word));
    readings.unshift({
      ref: normalizeArticleRef(`${last.ref} ${single ? word.toUpperCase() : word}`),
      end: last.end + token[0].length,
      letter: single ? "lower" : isLetter && last.letter === "none" ? "upper" : last.letter,
    });
  }
  return readings;
}

interface Candidate {
  start: number;
  end: number;
  /** Fin de ce qui a été compris (subdivisions comprises), où commence la suite à contrôler. */
  rest: number;
  article: ArticleIdentity | null;
  first: boolean;
  /** Le numéro finit par une lettre (forme « Code …, art. N ») : la suite permise est plus courte. */
  openLetter?: true;
  kind: "inverse" | "direct" | "version-inside";
}

const canonical = (title: string): string => CANONICAL_BY_KEY.get(titleKey(title)) ?? ABBREVIATIONS[title.replace(/\s/g, "").toLowerCase()]!;

/** « article N du Code … », en partant du mot « article ». */
function readInverse(text: string, m: RegExpExecArray): Candidate | null {
  const numberAt = m.index + m[0].length;
  const readings = readNumber(text, numberAt);
  for (const n of readings) {
    const of = at(OF_CODE_RE, text, n.end);
    if (!of) continue;
    const codeTitle = canonical(of[2] ?? of[3]!);
    if (isAmbiguousArticle(codeTitle, n.ref)) return { start: m.index, end: n.end + of[0].length, rest: n.end + of[0].length, article: null, first: false, kind: "inverse" };
    const sure = n.letter === "none" || isLetteredArticle(codeTitle, n.ref) || (n.letter === "upper" && LETTERED_CODES.has(codeTitle) && !/ [IVX]+(?: |$)/.test(n.ref));
    if (!sure) continue;
    const end = n.end + of[0].length;
    const first = HAS_OTHERS_RE.test(of[1]!.replace(/\(.*\)/, ""));
    return { start: m.index, end, rest: end, article: { codeTitle, articleRef: n.ref }, first, kind: "inverse" };
  }
  const base = readings.at(-1);
  const inside = base && at(VERSION_INSIDE_RE, text, base.end);
  if (inside && !ANOTHER_TEXT_RE.test(inside[1]!) && (OTHER_VERSION_RE.test(inside[0]) || PAST_RE.test(inside[1]!))) {
    return { start: m.index, end: base.end + inside[0].length, rest: base.end, article: null, first: false, kind: "version-inside" };
  }
  return null;
}

/** « Code …, art. N », en partant du titre. */
function readDirect(text: string, m: RegExpExecArray): Candidate | null {
  const sepAt = m.index + m[0].length;
  const sep = at(DIRECT_SEP_RE, text, sepAt);
  if (!sep) return null;
  const numberAt = sepAt + sep[0].length;
  const codeTitle = canonical(m[1]!);
  const readings = readNumber(text, numberAt);
  const n = readings.some((r) => isAmbiguousArticle(codeTitle, r.ref)) ? undefined : readings.find((r) => r.letter === "none" || isLetteredArticle(codeTitle, r.ref));
  if (!n) return /\p{N}/u.test(text.slice(numberAt, numberAt + 4)) ? { start: m.index, end: numberAt, rest: numberAt, article: null, first: false, kind: "direct" } : null;
  let { ref, end } = n;
  // Au CGI, « 39-1 » est le 1 de l'article 39 : seuls les numéros en « -0 » portent un tiret. Ailleurs, « 1231-1° » peut être
  // l'article 1231-1 ou le 1° de l'article 1231 : rien ne s'ouvre.
  const degree = ref.includes("-") && n === readings.at(-1) ? at(DEGREE_RE, text, end) : null;
  if (degree) {
    end += degree[0].length;
    if (codeTitle !== "Code général des impôts") return { start: m.index, end, rest: end, article: null, first: false, kind: "direct" };
    ref = ref.slice(0, ref.lastIndexOf("-")).replace(/-(?!0)\d+$/, "");
  }
  const more = at(AFTER_NUMBER_RE, text, end)?.[0] ?? "";
  return {
    start: m.index,
    end: n.end + (degree?.[0].length ?? 0),
    rest: end + more.length,
    article: { codeTitle, articleRef: ref },
    first: HAS_OTHERS_RE.test(more.replace(/\(.*\)/, "")),
    ...(/ [A-Z]{1,3}$/.test(n.ref) ? { openLetter: true as const } : {}),
    kind: "direct",
  };
}

function judge(text: string, c: Candidate, context: string, previous: CitationReading | undefined): CitationStatus {
  const before = text.slice(Math.max(0, c.start - 80), c.start);
  let rest = c.rest;
  if (c.kind === "inverse") rest += at(AFTER_CODE_RE, text, rest)?.[0].length ?? 0;
  rest += at(AFTER_ANY_RE, text, rest)?.[0].length ?? 0;
  if (FORMER_BEFORE_RE.test(before) || FORMER_AFTER_RE.test(text.slice(rest, rest + 80))) return "former";

  const { sentence, neighbours } = around(text, c.start, rest);
  const found = doubt(withoutReferences(sentence).replace(NOWADAYS, ""), withoutReferences(`${neighbours} § ${context}`));
  if (found) return found;
  if (!c.article || !at(c.openLetter ? AFTER_LETTER_OK_RE : AFTER_OK_RE, text, rest)) return "check";
  if (!(c.kind === "inverse" ? BEFORE_INVERSE_RE : BEFORE_DIRECT_RE).test(before)) return "check";
  // « art. L1, Code du travail, art. 9, Code civil » : le code suit l'article, « Code du travail, art. 9 » serait faux.
  if (c.kind === "direct" && AFTER_NUMBER_COMMA_RE.test(before) && !(previous?.status === "open" && c.start - previous.end < 60)) return "check";
  return buildLegalCitationSearchQuery(c.article.codeTitle, c.article.articleRef).length <= ARTICLE_QUERY_MAX_CHARS ? "open" : "check";
}

/**
 * Références d'un bloc de texte, dans l'ordre. `context` : titre ou phrase qui introduit le bloc (« Textes abrogés : »).
 * « article N du Code … » l'emporte quand deux lectures se chevauchent (« le Code civil, article 700 du Code de procédure civile »).
 */
export function readLegalCitations(text: string, context = ""): CitationReading[] {
  const candidates = [...text.matchAll(ART_RE)].map((m) => readInverse(text, m)).filter((c) => c !== null);
  const inverse = [...candidates];
  let i = 0;
  for (const m of text.matchAll(CODE_RE)) {
    const c = readDirect(text, m);
    if (!c) continue;
    while (i < inverse.length && inverse[i]!.end <= c.start) i++;
    if (inverse[i] && inverse[i]!.start < c.end) continue;
    candidates.push(c);
  }
  const out: CitationReading[] = [];
  for (const c of candidates.sort((a, b) => a.start - b.start)) {
    if (out.length > 0 && c.start < out.at(-1)!.end) continue;
    const status = judge(text, c, context, out.at(-1));
    out.push({
      start: c.start,
      end: c.end,
      status,
      ...(status === "open" ? { article: c.article! } : {}),
      ...(status === "open" && c.first ? { first: true as const } : {}),
    });
  }
  return out;
}
