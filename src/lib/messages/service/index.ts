/**
 * Messages from Fowlex to businesses (the messages redo, with 7.11): **What's new**, slides with
 * pictures shown once in a sheet, and **notices**, calm banners with a picture and a link. Written on
 * the console's Messages page (messages.send): a draft until published, then shown from its start
 * to its end (or until taken down) to the people its audience names (every business, some plans,
 * some states, named businesses; their owners or everyone on the team), each person until they put
 * it away; and emailed to them when asked. What each person did (saw, put away, clicked) is a
 * receipt, counted on the console with the emails opened. Every change is in the admin audit log.
 */

import "server-only";

export { stateOf, type MessageState } from "./state";
export { messagesFor, RECEIPTS, recordReceipt, type ReceiptKind } from "./app";
export { audienceCount } from "./audience";
export {
  MESSAGE_VIEWS,
  messagesDesk,
  messageDetail,
  audienceChoices,
  type MessageRow,
  type MessageDetail,
} from "./desk";
export { saveMessage, takeDown, duplicateMessage, deleteDraft } from "./saving";
export { openToken, sendDueMessageEmails, recordEmailOpen } from "./emails";
