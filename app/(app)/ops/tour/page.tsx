import Link from "next/link";
import { X } from "lucide-react";

export const metadata = { title: "AMBIT-OPS walkthrough" };

/** The beta walkthrough video, to watch again any time (it plays once right after the NDA is signed). */
export default function TourPage() {
  return (
    <div className="beta-video">
      <video src="/ops/beta-walkthrough.mp4" poster="/ops/beta-walkthrough.jpg" playsInline controls autoPlay preload="auto" />
      <Link href="/ops" className="beta-skip" aria-label="Close the video">
        Close <X size={15} />
      </Link>
    </div>
  );
}
