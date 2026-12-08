"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useDeleteMeeting, useUpdateMeeting } from "@/lib/api/hooks";
import { useApiErrorMessage } from "../lib/hooks";
import { Field } from "../primitives";

export function RenameMeetingDialog({
  meeting,
  open,
  onOpenChange,
}: {
  meeting: { id: string; title: string };
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("app.meetings.rename");
  const tc = useTranslations("app.common");
  const errorMessage = useApiErrorMessage();
  const update = useUpdateMeeting(meeting.id);
  const [title, setTitle] = useState(meeting.title);
  const [error, setError] = useState<string>();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const value = title.trim();
    if (!value) return setError(t("required"));
    if (value.length > 200) return setError(t("tooLong"));
    if (value === meeting.title) return onOpenChange(false);
    update.mutate(
      { title: value },
      {
        onSuccess: () => {
          toast.success(t("success"));
          onOpenChange(false);
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          setTitle(meeting.title);
          setError(undefined);
        }
        onOpenChange(o);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle className="text-h3 font-semibold">{t("title")}</DialogTitle>
            <DialogDescription>{t("description")}</DialogDescription>
          </DialogHeader>
          <Field id={`rename-${meeting.id}`} label={t("label")} error={error}>
            {(aria) => (
              <Input
                {...aria}
                value={title}
                maxLength={200}
                autoFocus
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (error) setError(undefined);
                }}
              />
            )}
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={update.isPending}>
              {update.isPending ? <Loader2 className="animate-spin" aria-hidden /> : null}
              {update.isPending ? tc("saving") : tc("save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteMeetingDialog({
  meeting,
  open,
  onOpenChange,
  onDeleted,
}: {
  meeting: { id: string; title: string };
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted?: () => void;
}) {
  const t = useTranslations("app.meetings.delete");
  const tc = useTranslations("app.common");
  const errorMessage = useApiErrorMessage();
  const del = useDeleteMeeting();

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("title", { title: meeting.title })}</AlertDialogTitle>
          <AlertDialogDescription>{t("body")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={del.isPending}>{tc("cancel")}</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={del.isPending}
            onClick={() =>
              del.mutate(meeting.id, {
                onSuccess: () => {
                  toast.success(t("success"));
                  onOpenChange(false);
                  onDeleted?.();
                },
                onError: (err) => toast.error(errorMessage(err)),
              })
            }
          >
            {del.isPending ? <Loader2 className="animate-spin" aria-hidden /> : null}
            {del.isPending ? tc("deleting") : t("confirm")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
