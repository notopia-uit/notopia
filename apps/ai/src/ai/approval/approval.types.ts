export type PendingApproval = {
  approvalId: string;
  toolCallId: string;
  toolName: string;
  input: unknown;
  preview: { title: string; description: string };
};
