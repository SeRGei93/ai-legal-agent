import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { listUserUploads } from "@/lib/uploads/service";
import { UploadClient } from "./upload-client";

export default async function UploadPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    redirect("/login");
  }

  const uploads = await listUserUploads(session.user.id);
  // Убираем markdown из начальных данных
  const initialUploads = uploads.map(({ markdown: _markdown, ...rest }) => rest);

  return <UploadClient initialUploads={initialUploads} />;
}
