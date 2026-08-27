/**
 * The running footer on every printed page.
 *
 * A printed brief that does not say which version it is, and which content hash
 * a named coach approved, is an untraceable document. This is the thing that
 * makes a piece of paper checkable against the console six weeks later.
 */
export function PrintFooter({
  engagementId,
  versionLabel,
  contentHash,
  approvalHash,
  approvedBy,
  approvedAt,
  printedNote,
}: {
  engagementId: string;
  versionLabel: string;
  contentHash: string;
  approvalHash: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  printedNote: string;
}) {
  const bound = approvalHash !== null && approvalHash === contentHash;
  return (
    <div className="print-footer" role="contentinfo">
      <div>
        Offerproof · {engagementId} · {versionLabel} · content sha256:{contentHash}
      </div>
      <div>
        {approvalHash === null
          ? "NOT APPROVED — this copy carries no operator approval and must not be sent to a customer."
          : bound
            ? `Approved by ${approvedBy ?? "unknown"} at ${approvedAt ?? "unknown"} · approval bound to sha256:${approvalHash}`
            : `APPROVAL VOID — the last approval (${approvedBy ?? "unknown"}, ${approvedAt ?? "unknown"}) was bound to sha256:${approvalHash}, which is not the content above.`}
      </div>
      <div>{printedNote}</div>
    </div>
  );
}
