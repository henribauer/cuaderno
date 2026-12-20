// Every form of ser and estar: finding the gap in a sentence (scripts/seed.js) and spotting the other verb in an answer (lib/grade.js).
const FORMS = {
  ser: 'ser soy eres es somos sois son era eras éramos erais eran fui fuiste fue fuimos fuisteis fueron seré serás será seremos seréis serán sería serías seríamos seríais serían sea seas seamos seáis sean siendo sido fuera fueras fuéramos fuerais fueran fuese fueses fuésemos fueseis fuesen fuere fueres fuéremos fuereis fueren sed',
  estar: 'estar estoy estás está estamos estáis están estaba estabas estábamos estabais estaban estuve estuviste estuvo estuvimos estuvisteis estuvieron estaré estarás estará estaremos estaréis estarán estaría estarías estaríamos estaríais estarían esté estés estemos estéis estén estando estado estuviera estuvieras estuviéramos estuvierais estuvieran estuviese estuvieses estuviésemos estuvieseis estuviesen estuviere estuvieres estuviéremos estuviereis estuvieren estad',
  // "sé" is left out: it is mostly saber's "I know". fuera ("outside") and estado ("state") still count, which only costs sentences.
};
/** A lower-case form → 'ser' or 'estar'. */
export const VERB = new Map(Object.entries(FORMS).flatMap(([verb, forms]) => forms.split(' ').map(form => [form, verb])));
const LIST = { ser: FORMS.ser.split(' '), estar: FORMS.estar.split(' ') };   // the two run in the same order
/** The same form of the other verb, a capital kept (soy → estoy, Es → Está); undefined for anything else. */
export function counterpart(form) {
  const low = form.toLowerCase(), verb = VERB.get(low);
  if (!verb) return undefined;
  const other = LIST[verb === 'ser' ? 'estar' : 'ser'][LIST[verb].indexOf(low)];
  return form === low ? other : other[0].toUpperCase() + other.slice(1);
}
