import { leaveDates } from "@/features/leave/leave-dates";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Trash2 } from "lucide-react";
import { statusVariant, type LeaveRow } from "./shared";
import { PageLoading } from "@/components/loading";

/**
 * Tab-trigger label for the "My leave" tab. Coordinators/admins see a
 * "Personal view" badge after the label so it's obvious the tab is scoped
 * to their own requests even though they have org-wide visibility.
 * Exported so UI tests can render it in isolation.
 */
export function MyLeaveTabLabel({ isCoordinatorOrAdmin }: { isCoordinatorOrAdmin: boolean }) {
  return (
    <>
      My leave
      {isCoordinatorOrAdmin && (
        <Badge variant="outline" className="text-xs font-normal">
          Personal view
        </Badge>
      )}
    </>
  );
}

/**
 * Description copy shown at the top of the "My leave" tab. Coordinators/
 * admins get an explainer that the tab is intentionally scoped to their own
 * requests and where to look for org-wide leave. Exported for UI tests.
 */
export function MyLeaveDescription({ isCoordinatorOrAdmin }: { isCoordinatorOrAdmin: boolean }) {
  return (
    <>
      {isCoordinatorOrAdmin
        ? "This tab shows only your own requests. As a coordinator/admin, you can also view other staff leave records in the Department calendar and All upcoming tabs."
        : "All your leave requests and their current status."}
    </>
  );
}

export function MyLeaveTab({
  loading,
  myRows,
  isCoordinatorOrAdmin,
  onCancel,
}: {
  loading: boolean;
  myRows: LeaveRow[];
  isCoordinatorOrAdmin: boolean;
  onCancel: (id: string) => void;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">My leave</CardTitle>
        <CardDescription>
          <MyLeaveDescription isCoordinatorOrAdmin={isCoordinatorOrAdmin} />
        </CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <PageLoading />
        ) : myRows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No requests yet.</p>
        ) : (
          <Table className="max-md:block max-md:[&_tbody]:block max-md:[&_thead]:sr-only max-md:[&_td]:min-w-0 max-md:[&_td]:whitespace-normal">
            <TableHeader>
              <TableRow>
                <TableHead>Dates</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Notes</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {myRows.map((r) => (
                <TableRow
                  key={r.id}
                  className="max-md:grid max-md:grid-cols-[1fr_auto] max-md:items-center max-md:py-2"
                >
                  <TableCell className="text-sm font-medium tabular-nums max-md:col-span-2">
                    {leaveDates(r)}
                  </TableCell>
                  <TableCell className="capitalize">{r.type}</TableCell>
                  <TableCell>
                    <Badge variant={statusVariant(r.status)} className="capitalize">
                      {r.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground max-w-sm whitespace-normal [overflow-wrap:anywhere] max-md:col-span-2 max-md:empty:hidden">
                    {r.conflict_notes && <div className="text-warning">⚠ {r.conflict_notes}</div>}
                    {r.decision_notes && <div>{r.decision_notes}</div>}
                    {r.reason && <div className="italic">{r.reason}</div>}
                  </TableCell>
                  <TableCell className="max-md:col-span-2 max-md:empty:hidden">
                    {r.status === "pending" && (
                      <Button
                        variant="outline"
                        className="min-h-11"
                        onClick={() => {
                          if (
                            window.confirm(
                              `Cancel your ${r.type} leave request for ${leaveDates(r)}?`,
                            )
                          )
                            onCancel(r.id);
                        }}
                        aria-label={`Cancel ${r.type} leave request for ${leaveDates(r)}`}
                      >
                        <Trash2 className="h-4 w-4" /> Cancel request
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
