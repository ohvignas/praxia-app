/**
 * Articles en vigueur dont le numéro porte une lettre en capitale (« 210 A », « 199 undecies B », « L100-1 A »), par code.
 * Relevé dans la base officielle LEGI (DILA, archive du 2026-11-08). Hors de cette liste, une lettre isolée après « Code …, art. N »
 * peut être l'initiale d'une personne : elle ne part jamais. « ? » : le même texte peut aussi désigner un paragraphe
 * (« 1383 I » est un article, et l'article 1383 a un I) ; rien ne s'ouvre.
 */
const LETTERED_ARTICLES: Readonly<Record<string, string>> = {
  "Code du travail":
    "D6323-1 A|L1453-1 A|L5214-1 A|L5214-1 B|L6331-1 A|L6332-1 A|L6351-1 A|R1442-22-8 A",
  "Code de commerce":
    "D910-1 B|D910-1 C|D910-1 E|D910-1 I|L444-1 A|L811-12 A|L910-1 A|L910-1 B|L910-1 C|L910-1 D|L910-1 E|L910-1 F|L910-1 G|" +
    "L910-1 H|L910-1 I?|L910-1 J|R713 A|R724-1 A",
  "Code pénal":
    "224-1 A|224-1 B|224-1 C|712-1 A",
  "Code de procédure pénale":
    "16-1 A|41-3-1 A|380-2-1 A|380-2-1 B|706-63-1 A|706-63-1 B|706-63-1 C|706-63-1 D|706-63-1 E|706-63-1 F|706-63-1 G|" +
    "706-63-1 H|717-1 A|775-1 A|D1-12-1 A|D47-12-1 A",
  "Code de la sécurité sociale":
    "L114-1 A|L161-23-1 A|L162-1-12-1 A|L173-2-0-1 A|L243-7-1 A|L245-5-1 A|L351-1-1 A|L351-7-1 A|L434-1 A|L643-1 A|L766-8-1 A",
  "Code de la consommation":
    "L132-1 A",
  "Code général des impôts":
    "1 A|4 A|4 B|14 A|35 A|38 bis A|38 bis B|38 bis B bis|38 bis C|38 bis-0 A|38 bis-0 A bis|38 quinquies A|39 A|39 AA|" +
    "39 AA quater|39 AA quinquies|39 AB|39 B|39 C|39 D|39 E|39 F|39 G|39 bis A|39 bis B|39 decies A|39 decies B|" +
    "39 decies C|39 decies C bis|39 decies D|39 decies E|39 decies F|39 decies G|39 duodecies A|39 octies A|39 octies C|" +
    "39 octies D|39 octies E|39 octies F|39 quindecies A|39 quinquies C|39 quinquies D|39 quinquies DA|39 quinquies E|" +
    "39 quinquies F|39 quinquies FA|39 quinquies FB|39 quinquies FC|39 quinquies G|39 quinquies GA|39 quinquies GB|" +
    "39 quinquies GC|39 quinquies GE|39 quinquies GF|39 quinquies I?|39 ter C|44 octies A|44 octies B|44 quindecies A|" +
    "44 sexies A|44 sexies-0 A|53 A|61 A|69 C|69 D|69 E|72 A|72 A bis|72 B|72 B bis|72 C|72 E|72 E bis|72 F|73 A|73 B|" +
    "73 C|73 D|73 E|74 A|74 B|75-0 A|75-0 B|75-0 C|75-0 D|76 A|77 A|80 undecies A|80 undecies B|81 A|81 D|83 A|84 A|" +
    "87 A|87-0 A|87-0 A bis|89 A|92 A|93 A|93 B|96 A|96 B|115 A|119 bis A|124 A|124 B|124 C|124 D|124 E|125 A|125 D|" +
    "125-0 A|125-00 A|131 ter A|150 A bis|150 U|150 UA|150 UB|150 UC|150 UD|150 V|150 VA|150 VB|150 VC|150 VD|150 VE|" +
    "150 VF|150 VG|150 VH|150 VH bis|150 VH ter|150 VI|150 VJ|150 VK|150 VL|150 VM|150-0 A|150-0 B|150-0 B bis|" +
    "150-0 B quater|150-0 B quinquies|150-0 B ter|150-0 C|150-0 D|150-0 D ter|150-0 E|150-0 F|151 octies A|151 octies B|" +
    "151 octies C|151 octies D|151 septies A|151 septies B|154 bis A|154 bis-0 A|155 A|155 B|163 bis AA|163 bis B|163 bis D|" +
    "163 bis E|163 bis F|163 bis G|163 bis H|163 quinquies B|163 quinquies C|163 quinquies C bis|163 quinquies D|163-0 A|" +
    "163-0 A bis|163-0 A ter|164 A|164 B|164 D|175 A|182 A|182 A bis|182 A ter|182 B|182 B bis|196 A bis|196 B|197 A|" +
    "197 B|197 C|199 decies E|199 decies EA|199 decies G|199 decies I|199 quater A|199 quater C|199 quater F|199 ter A|" +
    "199 ter B|199 ter B bis|199 ter C|199 ter D|199 ter E|199 ter I?|199 ter K|199 ter N|199 ter S|199 ter T|199 ter U|" +
    "199 ter V?|199 ter-0 B|199 terdecies-0 A|199 terdecies-0 A bis|199 terdecies-0 A ter|199 terdecies-0 AA|199 terdecies-0 AB|" +
    "199 terdecies-0 B|199 terdecies-0 C|199 tervicies A|199 undecies A|199 undecies B|199 undecies C|199 undecies D|" +
    "199 undecies E|199 undecies F|200 A|200 B|200 C|200 decies A|200 quater A|200 quater B|200 quater C|200-0 A|202 ter A|" +
    "204 A|204 B|204 C|204 D|204 E|204 F|204 G|204 H|204 I?|204 J|204 K|204 L|204 M|204 N|205 A|205 B|205 C|205 D|" +
    "208 A|208 B|208 C|208 C bis|208 C ter|208 D|208 ter A|208 ter B|209 B|209 quater D|209-0 A|209-0 B|210 A|210 B|" +
    "210 C|210 D|210 E bis|210 F|210-0 A|216 A|218 A|220 B|220 B bis|220 C|220 D|220 E|220 F|220 G|220 K|220 M|220 P|" +
    "220 Q|220 Q bis|220 R|220 S|220 T|220 X?|220 Z|220 Z bis|220 Z octies|220 Z quater|220 Z quinquies|220 Z septies|" +
    "220 Z sexies|220 Z ter|220 undecies A|223 A|223 A bis|223 B|223 B bis|223 C|223 D|223 E|223 F|223 G|223 H|223 I?|" +
    "223 K|223 L|223 N|223 O|223 Q|223 R|223 S|223 T|223 U|223 VJ|223 VK|223 VL|223 VL bis|223 VL ter|223 VM|223 VM bis|" +
    "223 VM quater|223 VM quinquies|223 VM sexies|223 VM ter|223 VN|223 VN bis|223 VO|223 VO bis|223 VO decies|" +
    "223 VO duodecies|223 VO nonies|223 VO octies|223 VO quater|223 VO quaterdecies|223 VO quindecies|223 VO quinquies|" +
    "223 VO septies|223 VO sexies|223 VO ter|223 VO terdecies|223 VO undecies|223 VP|223 VP bis|223 VP quater|223 VP quinquies|" +
    "223 VP ter|223 VQ|223 VQ bis|223 VQ quater|223 VQ quinquies|223 VQ ter|223 VR|223 VR bis|223 VR quater|223 VR quinquies|" +
    "223 VR sexies|223 VR ter|223 VS|223 VS bis|223 VS ter|223 VT|223 VT bis|223 VT quater|223 VT ter|223 VU|223 VU bis|" +
    "223 VU octies|223 VU quater|223 VU quinquies|223 VU septies|223 VU sexies|223 VU ter|223 VV|223 VV bis|223 VV quater|" +
    "223 VV quinquies|223 VV ter|223 VW|223 VW bis|223 VW nonies|223 VW octies|223 VW quater|223 VW quater A|223 VW quinquies|" +
    "223 VW septies|223 VW sexies|223 VW ter|223 VX|223 VX bis|223 VX quater|223 VX ter|223 VY|223 VY bis|223 VY quater|" +
    "223 VY ter|223 VZ|223 VZ bis|223 VZ nonies|223 VZ octies|223 VZ quater|223 VZ quinquies|223 VZ septies|223 VZ sexies|" +
    "223 VZ ter|223 W|223 WA|223 WA bis|223 WA octies|223 WA quater|223 WA quinquies|223 WA quinquies A|223 WA septies|" +
    "223 WA sexies|223 WA ter|223 WB|223 WB bis|223 WB quater|223 WB quinquies|223 WB ter|223 WC|223 WC bis|223 WC quater|" +
    "223 WC ter|223 WD|223 WD bis|223 WD quater|223 WD ter|223 WE|223 WE bis|223 WE ter|223 WF|223 WF bis|223 WG|223 WH|" +
    "223 WH bis|223 WH ter|223 WI|223 WJ|223 WK|223 WK bis|223 WK quater|223 WK ter|223 WL|223 WL bis|223 WL quater|" +
    "223 WL ter|223 WM|223 WM bis|223 WN|223 WN bis|223 WN quater|223 WN quinquies|223 WN ter|223 WO|223 WO bis|" +
    "223 WO quater|223 WO ter|223 WP|223 WP bis|223 WP quater|223 WP quinquies|223 WP septies|223 WP sexies|223 WP ter|223 WQ|" +
    "223 WQ bis|223 WR|223 WR bis|223 WS|223 WS bis|223 WS quater|223 WS quinquies|223 WS septies|223 WS sexies|223 WS ter|" +
    "223 WT|223 WT bis|223 WT quater|223 WT quinquies|223 WT ter|223 WU|223 WU bis|223 WU ter|223 WV|223 WV bis|" +
    "223 WV quater|223 WV quinquies|223 WV ter|223 WW|223 WW bis|223 WW ter|223 WX|223 WX bis|223 WX quater|223 WX ter|" +
    "223 WY|223 WZ|223 quinquies A|223 quinquies B|223 quinquies C|231 A|231 bis D|231 bis I|231 bis L|231 bis N|231 bis P|" +
    "231 bis Q|231 bis R|231 bis S|231 bis U|231 bis V|235 ter C|235 ter X?|235 ter XA|235 ter XB|235 ter ZC|235 ter ZD|" +
    "235 ter ZD bis|235 ter ZE|235 ter ZE bis|235 ter ZG|237 bis A|237 ter A|238 A|238 bis AB|238 bis B|238 bis C|238 bis GA|" +
    "238 bis GB|238 bis GC|238 bis GD|238 bis HE|238 bis HF|238 bis HG|238 bis HH|238 bis HI|238 bis HJ|238 bis HK|" +
    "238 bis HL|238 bis HM|238 bis HO|238 bis HP|238 bis HQ|238 bis HR|238 bis HS|238 bis HT|238 bis HU|238 bis HV|" +
    "238 bis HW|238 bis HX|238 bis HY|238 bis HZ|238 bis HZ bis|238 bis I?|238 bis J|238 bis JB|238 bis K|238 bis L|" +
    "238 bis LA|238 bis M|238 bis-0 A|238 bis-0 I|238 bis-0 I bis|238 bis-0 I ter|238 octies A|238 octies B|238 octies C|" +
    "238 quater A|238 quater B|238 quater C|238 quater D|238 quater E|238 quater F|238 quater G|238 quater H|238 quater I|" +
    "238 quater J|238 quater K|238 quater L|238 quater M|238 quater N|238 quater O|238 quater P|238 quater Q|238 septies A|" +
    "238 septies B|238 septies C|238 septies D|238 septies E|238 septies F|238-0 A|239 bis AA|239 bis AB|239 quater A|" +
    "239 quater B|239 quater C|239 quater D|239 sexies B|239 sexies C|239 sexies D|242 ter B|242 ter C|242 ter D|242 ter E|" +
    "244 bis A|244 bis B|244 bis C|244 quater A|244 quater B|244 quater B bis|244 quater C|244 quater E|244 quater F|" +
    "244 quater I|244 quater J|244 quater K|244 quater L|244 quater O|244 quater T|244 quater U|244 quater V|244 quater W|" +
    "244 quater X|244 quater Y|248 A|248 B|248 C|248 E|248 F|248 G|256 A|256 B|256 C|258 A|258 C|258 D|259 A|259 B|" +
    "259 C|259 D|259-0 A|260 A|260 B|260 C|260 CA|260 D|261 B|261 C|261 D|261 E|261 G|273 septies A|273 septies B|" +
    "273 septies C|273 septies D|273 septies E|277 A|278 sexies A|278 sexies B|278 sexies-0 A|278-0 B|278-0 bis A|279-0 bis A|" +
    "285 A|286 ter A|289 A|289 A bis|289 B|289 D|289 E|290 A|290 B|293 A|293 A bis|293 A quater|293 A ter|293 B|" +
    "293 B bis|293 B ter|293 BA|293 C|293 D|293 E|293 F|293-0 B|297 A|297 C|297 D|297 E|297 F|297 G|298 sexdecies A|" +
    "298 sexdecies B|298 sexdecies C|298 sexdecies D|298 sexdecies E|298 sexdecies F|298 sexdecies G|298 sexdecies H|" +
    "298 sexdecies I?|298 sexdecies J|298 sexies A|302 B|302 D bis|302 F ter|302 G|302 H quater|302 H ter|302 M|302 M bis|" +
    "302 P|302 Q|302 U bis|302 V bis|302 bis MB|302 bis N|302 bis O|302 bis P|302 bis R|302 bis S|302 bis T|302 bis U|" +
    "302 bis V|302 bis W|302 bis WA|302 bis WB|302 bis WC|302 bis WD|302 bis WE|302 bis WF|302 bis WG|302 bis X|302 bis XA|" +
    "302 bis ZA|302 bis ZG|302 bis ZH|302 bis ZI|302 bis ZJ|302 bis ZK|302 bis ZL|302 bis ZM|302 bis ZN|302 bis ZO|" +
    "302 septies A|302 septies A bis|302 septies A ter|302 septies A ter A|302 septies A ter B|302 septies AA|302 septies B|" +
    "575 D|575 E|635 A|635-0 A|638 A|640 A|732 A|749 A|749 B|750 bis B|750 bis C|754 A|754 B|757 A|757 B|757 C|764 A|" +
    "776 A|784 A|784 B|784 C|787 A|787 B|787 C|790 A|790 A bis|790 B|790 D|790 E|790 F|790 G|790 H|795 A|795 B|" +
    "795-0 A|797 A|808 A|814 C|816 A|817 A|817 B|832 A|881 A|881 B|881 C|881 D|881 E|881 F|881 G|881 H|881 I?|881 J|" +
    "881 K|881 L|881 M|881 N|881 O|900 A|900 B|916 A|990 D|990 E|990 F|990 FA|990 G|990 I|990 I bis|990 J|1018 A|" +
    "1018 A bis|1039 A|1042 A|1042 B|1043 A|1043 B|1043-0 A|1044 A|1089 A|1089 B|1090 A|1090 B|1090 D|1378 quater A|" +
    "1382 B|1382 C|1382 C bis|1382 D|1382 E|1382 G|1382 H|1382 J|1383 A|1383 C ter|1383 D|1383 E|1383 E bis|1383 F|" +
    "1383 G|1383 G bis|1383 G ter|1383 H|1383 I?|1383 J|1383 K|1383-0 B|1383-0 B bis|1384 A|1384 B|1384 C|1384 C bis|" +
    "1384 D|1384 E|1384 F|1384 G|1384-0 A|1388 quinquies A|1388 quinquies B|1388 quinquies C|1391 B|1391 B bis|1391 B ter|" +
    "1391 C|1391 D|1391 E|1394 B|1394 B bis|1394 C|1394 D|1395 A|1395 A bis|1395 A ter|1395 B|1395 B bis|1395 E|1395 G|" +
    "1395 H|1398 A|1414 A|1414 B|1461 A|1463 A|1463 B|1464 A|1464 B|1464 C|1464 D|1464 E|1464 F|1464 H|1464 I?|" +
    "1464 I bis?|1464 M|1465 A|1465 B|1466 A|1466 B|1466 B bis|1466 D|1466 F|1466 G|1467 A|1472 A ter|1499 A|1499-0 A|" +
    "1499-00 A|1518 A|1518 A bis|1518 A quater|1518 A quinquies|1518 A quinquies A|1518 A sexies|1518 A ter|1518 B|1518 C|" +
    "1518 D|1518 F|1519 A|1519 B|1519 C|1519 D|1519 E|1519 F|1519 G|1519 H|1519 HA|1519 HB|1519 I?|1594 A|1594 B|1594 D|" +
    "1594 E|1594 F quinquies|1594 F septies|1594 F sexies|1594 F ter|1594 G|1594 H|1594 H bis|1594 I|1594 I bis|1594 I ter|" +
    "1594 J|1594 J bis|1594-0 F sexies|1594-0 G|1599 quater A|1599 quater A bis|1599 quater B|1599 quater C|1599 quater D|" +
    "1599 quater E|1599 quinquies B|1600 A|1600-0 C|1600-00 C|1600-0 D|1600-0 E|1600-0 G|1600-0 H|1600-0 I|1600-0 J|" +
    "1601-0 A|1607 A|1609 B|1609 C|1609 D|1609 G|1609 H|1609 I|1609 nonies C|1609 nonies G|1609 quinquies BA|" +
    "1609 quinquies C|1609 sexdecies C|1635 bis A|1635 bis AE|1635 bis AF|1635 bis AG|1635 bis AH|1635 bis N|1635 bis P|" +
    "1635 bis Q|1635 quater A|1635 quater B|1635 quater C|1635 quater D|1635 quater E|1635 quater F|1635 quater G|" +
    "1635 quater H|1635 quater I|1635 quater J|1635 quater K|1635 quater L|1635 quater M|1635 quater N|1635 quater O|" +
    "1635 quater P|1635 quater Q|1635 quater R|1635 quater S|1635 quater T|1636 B decies|1636 B nonies|1636 B octies|" +
    "1636 B septies|1636 B sexies|1636 B undecies|1636 C|1639 A|1639 A bis|1639 A quater|1639 A ter|1640 B|1640 C|1640 D|" +
    "1640 E|1640 F|1640 G|1640 H|1647 B sexies|1647 B sexies A|1647 D|1647-00 A|1648 A|1648 AC|1649 A|1649 A bis|" +
    "1649 A quater|1649 A ter|1649 AA|1649 AB|1649 AC|1649 AC bis|1649 AC quater|1649 AC quinquies|1649 AC sexies|1649 AC ter|" +
    "1649 AD|1649 AE|1649 AF|1649 AG|1649 AH|1649 B|1649 bis A|1649 bis B|1649 bis C|1649 nonies A|1649 quater A|" +
    "1649 quater B bis|1649 quater B quater|1649 quater B quinquies|1649 quater B ter|1649 quater E|1649 quater H|" +
    "1649 quater-0 B bis|1649 quater-0 B ter|1649 ter A|1649 ter B|1649 ter C|1649 ter D|1649 ter E|1650 A|1650 B|1651 A|" +
    "1651 B|1651 C|1651 D|1651 E|1651 F|1651 G|1651 H|1651 I?|1651 J|1651 K|1651 L|1651 L bis|1651 M|1653 A|1653 B|" +
    "1653 BA|1653 C|1653 D|1653 E|1653 F|1655 A|1655 sexies A|1659 A|1663 B|1663 C|1668 B|1668 D|1671 A|1671 C|1679 A|" +
    "1679 bis B|1680 A|1681 F|1681 quater A|1691 bis A|1693 ter A|1698 C|1698 D|1716 A|1723 ter-0 A|1723 ter-00 B|1724 A|" +
    "1724 quater B|1724 quater C|1727 A|1729 A|1729 A bis|1729 B|1729 C|1729 C bis|1729 C ter|1729 D|1729 E|1729 F|" +
    "1729 F bis|1729 G|1729 H|1729-0 A|1731 A|1731 A bis|1731 B|1739 A|1740 A|1740 A bis|1740 B|1740 C|1740 D|1740 E|" +
    "1740-00 A|1740-0 A|1740-00 AB|1740-0 B|1740-0 C|1741 A|1751 A|1753 bis A|1753 bis B|1758 A|1759-0 A|1763 A|1763 B|" +
    "1763 C|1763 E|1771 A|1783 A|1783 B|1788 A|1788 B|1788 C|1788 D|1788 E|1788 F|1804 C|1840 B|1840 C|1840 D|1840 E|" +
    "1840 F|1840 G|1840 G bis|1840 G ter|1840 H|1840 I|1840 J|1840 O|1840 P|1840 Q|1840 R|1840 X|1840 Y|1965 A|1965 B|" +
    "1965 C|1965 E|1965 FA|1965 L",
  "Livre des procédures fiscales":
    "L10 A|L10 B|L10 BA|L10-0 A|L10-0 AA|L10-0 AB|L10-0 AC|L10-0 AD|L11 A|L13 A|L13 AA|L13 AB|L13 B|L13 BA|L13 C|L13 CA|" +
    "L13 D|L13 E|L13 F|L13 G|L13-0 A|L14 A|L14 B|L16 A|L16 AA|L16 B|L16 BA|L16 C|L16 D|L16 E|L16 F|L16 G|L16 H|L16 I?|" +
    "L16 J|L16 K|L16-0 BA|L21 A|L21 B|L23 A|L23 C|L45 B|L45 BA|L45 C|L45 F|L45 G|L45-0 A|L47 A|L47 AA|L47 AB|L47 B|" +
    "L47 C|L52 A|L52 B|L54 A|L54 B|L54 C|L57 A|L59 A|L59 B|L59 C|L59 C bis|L59 D|L61 C|L61 D|L62 A|L64 A|L64 B|L64 C|" +
    "L66 A|L67 A|L67 B|L70 A|L72 A|L76 A|L76 AA|L76 B|L76 C|L80 A|L80 B|L80 C|L80 CA|L80 CB|L80 D|L80 E|L80 F|L80 FA|" +
    "L80 G|L80 H|L80 I?|L80 J|L80 K|L80 L|L80 O|L80 P|L80 PA|L80 PB|L80 PC|L80 Q|L80 R|L80-0 A|L81 A|L81 B|L82 A|" +
    "L82 AA|L82 B|L82 C|L83 A|L83 C|L83 D|L83 E|L84 A|L84 B|L84 C|L84 D|L84 E|L84 F|L85 A|L85-0 A|L85-0 B|L86 A|L94 A|" +
    "L96 A|L96 B|L96 CA|L96 F|L96 G|L96 H|L96 I?|L96 J|L96 K|L98 A|L98 B|L98 C|L98 D|L98 E|L101 A|L102 AA|L102 AB|" +
    "L102 AC|L102 AG|L102 AH|L102 B|L102 B bis|L102 C|L102 D|L102 E|L103 A|L103 C|L107 A|L107 B|L112 A|L112 B|L114 A|" +
    "L116 A|L124 A|L124 B|L132 A|L134 A|L134 B|L134 C|L134 D|L134 E|L135 A|L135 B|L135 D|L135 F|L135 G|L135 H|L135 I?|" +
    "L135 J|L135 JA|L135 K|L135 L|L135 M|L135 O|L135 P|L135 Q|L135 R|L135 T|L135 U|L135 V?|L135 W|L135 X?|L135 XA|" +
    "L135 Y|L135 Z|L135 ZA|L135 ZAA|L135 ZB|L135 ZC|L135 ZD|L135 ZE|L135 ZF|L135 ZG|L135 ZH|L135 ZI|L135 ZJ|L135 ZK|" +
    "L135 ZL|L135 ZM|L135 ZN|L135 ZO|L135 ZP|L135 ZQ|L135 ZR|L135 ZS|L135 ZT|L136 A|L139 A|L139 B|L140 A|L141 A|L142 A|" +
    "L145 A|L145 B|L145 C|L145 D|L146 A|L147 A|L147 C|L151 A|L151 B|L151 C|L152 A|L152 B|L153 A|L158 A|L158 B|L162 A|" +
    "L162 B|L162 C|L163 A|L166 A|L166 AA|L166 B|L166 BA|L166 C|L166 D|L166 E|L166 F|L166 FA|L166 G|L167 A|L169 A|L171 A|" +
    "L171 B|L171-0 A|L172 C|L172 E|L172 G|L172 H|L172 I?|L175 A|L177 A|L177 B|L181 A|L181 B|L181-0 A|L181-0 B|L183 A|" +
    "L188 A|L188 AA|L188 B|L188 C|L190 A|L195 A|L198 A|L199 B|L199 C|L201 D|L205 A|L208 A|L208 B|L225 A|L228 B|L228 C|" +
    "L247 A|L247 C|L247 D|L247-0 A|L251 A|L251 B|L251 C|L251 D|L251 E|L251 F|L251 G|L251 H|L251 I?|L251 J|L251 K|L251 L|" +
    "L251 M|L251 N|L251 O|L251 P|L251 Q|L251 R|L251 S|L251 T|L251 U|L251 V?|L251 W|L251 X?|L251 Y|L251 Z|L251 ZA|" +
    "L251 ZB|L251 ZC|L251 ZD|L251 ZE|L251 ZF|L251 ZG|L251 ZH|L252 A|L252 B|L255 A|L256 A|L256 B|L256 C|L256 D|L256 E|" +
    "L257 A|L257 B|L257 C|L257-0 A|L257-0 B|L258 A|L269 A|L269 B|L273 A|L273 B|L273-0 A|L275 A|L279 A|L283 A|L283 B|" +
    "L283 C|L283 D|L283 E|L283 F|L286 A|L286 B|L286 C|L286 D|L288 A|R60-1 A|R60-1 B|R60-2 A|R60-2 B|R247-5 C",
  "Code de l'environnement":
    "D224-15-12 C|D224-15-12 D|D224-15-12 E|D224-15-12 F|D224-15-12 G|D556-1 A|D561-12-10 A|L213-10-1 A|L219-1 A|L222-1 A|" +
    "L222-1 B|L222-1 C|L222-1 D|L222-1 E|L321-13 A|L350-1 A|L350-1 B|L350-1 C|L411-1 A|L413-1 A|L421-1 A|L511-1 A|" +
    "L542-12-1 A|L556-1 A|R224-15-12 A|R224-15-12 B|R556-1 B",
  "Code de la santé publique":
    "D1411-40 A|L1121-16-1 A|L1231-1 A|L1231-1 B|L1321-1 A|L1321-1 B|L1324-1 A|L1324-1 B|L1337-1 A|L3221-4-1 A|L3231-1 A|" +
    "L3515-2-1 A|L5125-1-1 A|L5215-1 A|L6114-1-1 A|R1321-1 A|R1335-8-1 A|R1335-8-1 B",
  "Code de l'urbanisme":
    "L324-2-1 A|L324-2-1 B|L324-2-1 C",
  "Code de la construction et de l'habitation":
    "L631-7-1 A|L631-7-1 B",
  "Code monétaire et financier":
    "D211-1 A|L312-1-1 A|L312-1-1 B|L561-14-1 A",
  "Code de l'action sociale et des familles":
    "D313-2-1 A|L146-1 A",
  "Code général des collectivités territoriales":
    "L2113-8-1 A|L2113-9-1 A|L2121-22-1 A|L5210-1-1 A|L5211-5-1 A|L5211-10-1 A",
  "Code de l'entrée et du séjour des étrangers et du droit d'asile":
    "L312-1 A|R421-16 A|R421-21 A|R421-21 B|R421-21 C|R421-24 A|R421-38 A|R421-51 A|R521-1 A|R562-1 A",
  "Code de la route":
    "L211-1 A|L221-1 A",
  "Code des transports":
    "L1241-4-1 A|L1252-1 A|L2111-9-1 A|L2111-9-1 B|L2111-10-1 A|L2251-1-1 A|L5114-1 A|L5241-2-1 A|L5241-4-1 A|L5242-1 A|" +
    "R5112-1 A|R5114-1 A",
  "Code de l'énergie":
    "L100-1 A|L144-1 A|L314-1 A",
  "Code général de la propriété des personnes publiques":
    "L2122-1-1 A",
  "Code rural et de la pêche maritime":
    "D236-1 A|D236-1 B|D811-83-9 A|L1 A|L236-1 A|L253-1 A|L361-4 A|L731-14-1 A|L951-1 A",
  "Code de la défense":
    "L1332-6-1 A|L1332-6-1 AA",
  "Code électoral":
    "L47 A|L439-1 A|L558-1 A|L567-1 A|R130 A",
  "Code du sport":
    "L332-16-1 A",
  "Code du patrimoine":
    "L310-1 A",
  "Code de la sécurité intérieure":
    "L434-1 A|L515-1 A|L613-7-1 A|L855-1 A|L855-1 B|L855-1 C|R313-1 A|R313-1 B|R313-1 C|R313-1 D|R313-1 E|R313-1 F|R317-1 A",
};

const BY_CODE = new Map(Object.entries(LETTERED_ARTICLES).map(([code, refs]) => [code, new Set(refs.split("|"))] as const));

/** Ce numéro, lettre comprise, est-il sûrement un article de ce code ? */
export function isLetteredArticle(codeTitle: string, articleRef: string): boolean {
  return BY_CODE.get(codeTitle)?.has(articleRef) === true;
}

/** « 1383 I » : article, ou paragraphe d'un autre article. */
export function isAmbiguousArticle(codeTitle: string, articleRef: string): boolean {
  return BY_CODE.get(codeTitle)?.has(`${articleRef}?`) === true;
}
