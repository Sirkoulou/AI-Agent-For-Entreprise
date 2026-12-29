import { redirect } from "next/navigation";

export default function DocumentsRedirect() {
  redirect("/chat?mode=file");
}
