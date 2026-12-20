/**
 * An answer other than 200 that is safe to show the page: its message never carries a path or a stack. The page puts
 * the message inside its own sentences ("That was not saved. … Unsaved cards are back in your queue."), so it always
 * ends as a sentence: a full stop is added when it ends in none of . ! ?
 */
export class Refusal extends Error {
  constructor(status, message) { super(message && !/[.!?]$/.test(message) ? `${message}.` : message); this.status = status; }
}
/** @returns {never} */
export const refuse = (status, message) => { throw new Refusal(status, message); };
