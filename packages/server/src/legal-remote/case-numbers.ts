// Numéros de dossier (pourvoi, requête, répertoire général) : refusés avant tout envoi par les outils de l'assistant.
// L'assistant ne sait pas d'où vient le numéro (question de l'avocat ou pièce du dossier) : faute de pouvoir le
// distinguer, il ne sort pas. Un ECLI au motif strict est un identifiant public : il est retiré avant le contrôle.
import { ECLI_STRICT_RE } from "./prepare-query";

/**
 * Numéro de pourvoi (« 17-21.044 », « 19-12345 ») ou de requête administrative (« n° 412345 ») : peut venir du
 * dossier de l'avocat, ne sort pas. Un numéro de loi ou de décret (« n° 2008-596 ») n'en est pas un.
 */
// Répertoire général : « RG 19/01234 », « R.G. : 2019/01234 », « RG n° 19/01234 ».
const RG_NUMBER_RES = [
  /\bR\.?G\.?[\s:.]{0,3}\d{2,4}\/\d{3,6}\b/iu,
  /\bR\.?G\.?[\s:.]{0,3}n[°o][\s:.]{0,3}\d{2,4}\/\d{3,6}\b/iu,
  // « n° 19/01234 » sans « RG » : année sur 2 ou 4 chiffres puis 5 chiffres. Un acte de l'Union (« n° 2016/679 »,
  // « n° 1215/2012 ») a au plus 4 chiffres après la barre : il passe.
  /(?<![a-z])n[°o][\s:.]{0,3}(?:\d{2}|\d{4})\/\d{5}\b/iu,
];
const CASE_NUMBER_RES = [
  // Pourvoi : « 17-21.044 », « 19-12345 ».
  /(?<![\d-])\d{2}-\d{2}\.?\d{3}(?![\d-])/u,
  // Requête CAA / TA : « 19PA01234 ».
  /\b\d{2}[A-Z]{2}\d{5}\b/u,
  ...RG_NUMBER_RES,
  // « requête 412345 », « numéro de pourvoi 412345 » (ramené à « pourvoi » avant le contrôle), « requête n° 412 345 ».
  /\b(?:requ[eê]te|pourvoi|num[ée]ro)[\s:.]{0,3}(?:\d{5,7}|\d{2,3}[\s.]\d{3})\b/iu,
  /\b(?:requ[eê]te|pourvoi|num[ée]ro)[\s:.]{0,3}n[°o][\s:.]{0,3}(?:\d{5,7}|\d{2,3}[\s.]\d{3})\b/iu,
  // « n° 412345 » — sauf après « loi », « décret », « ordonnance », « arrêté ».
  /(?<!(?:loi|d[ée]cret|ordonnance|arr[êe]t[ée])\s{1,3})(?<![a-z])n[°o][\s:.]{0,3}(?:\d{5,7}|\d{2,3}[\s.]\d{3})\b/iu,
];
// Un ECLI est un identifiant public ; celui d'une cour administrative d'appel contient le numéro de requête
// (« ECLI:FR:CAAPA:2019:19PA01234.20190312 ») : il est retiré avant le contrôle.
export const hasCaseNumber = (text: string): boolean => {
  // NFKC comme la préparation des termes : des chiffres pleine chasse (« １７-２１.０４４ ») deviennent ASCII.
  const rest = text.normalize("NFKC").replace(ECLI_STRICT_RE, " ").replace(/num[ée]ro\sde\s(requ[eê]te|pourvoi)/giu, "$1");
  return CASE_NUMBER_RES.some((re) => re.test(rest));
};
/**
 * Numéro de répertoire général seul. Il identifie l'affaire d'un client devant une juridiction et n'est l'identifiant
 * d'aucune décision publiée : l'écran Bibliothèque le refuse même saisi par l'avocat (le pourvoi et la requête, eux,
 * y partent : ils identifient une décision publiée).
 */
export const hasRgNumber = (text: string): boolean => {
  const rest = text.normalize("NFKC");
  return RG_NUMBER_RES.some((re) => re.test(rest));
};
export const CASE_NUMBER_REFUSED =
  "Je n'envoie pas cette demande : elle contient un numéro de pourvoi, de requête ou de RG, qui peut venir du dossier. Cite la décision par juridiction et date (ex. « Cass. soc., 12 mars 2019 ») ou par son ECLI, ou cherche par notion juridique. Si l'avocat veut chercher ce numéro lui-même, il peut le saisir dans l'écran Bibliothèque.";

