// Admin-only support-chat email text. Kept pure so contract tests can cover
// registered-with-phone, registered-without-phone, and guest cases without
// sending mail. Never include this text in a chat reply or public response.
export function adminChatEmailText({ ticketSeq, userEmail, phone, isGuest, firstMsg }) {
  const link = `https://kargo.software/admin.html?ticket=${ticketSeq || ""}#chats`;
  let phoneLine;
  if (phone) {
    const digits = String(phone).replace(/\D/g, "");
    phoneLine = `Phone: ${phone}\nCall: tel:${phone}\nWhatsApp: https://wa.me/${digits}`;
  } else if (isGuest) {
    phoneLine = "Phone: guest — no phone number";
  } else {
    phoneLine = "Phone: registered user — phone number not registered";
  }
  return `A new support chat arrived on kargo.\n\nTicket: #${ticketSeq || "?"}\nFrom: ${userEmail || (isGuest ? "guest" : "registered user")}\n${phoneLine}\nFirst message: ${String(firstMsg || "").slice(0, 300)}\n\nView the chat: ${link}`;
}
