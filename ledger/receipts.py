"""Receipt photos and PDFs attached to entries.

Files live in the data folder under a random name and are only ever sent
through this view, which checks the entry belongs to the asking household.
The content is checked by its first bytes, not by the name or the browser's
claim, so a renamed web page can never be served back as a receipt.
"""
import secrets

from django.core.files.base import ContentFile
from django.db.models.signals import post_delete
from django.dispatch import receiver
from django.http import FileResponse
from rest_framework import status
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.backups import mirror_receipts

from .models import Transaction
from .permissions import IsHouseholdMember
from .years import ensure_open

MAX_BYTES = 5 * 1024 * 1024
# (start of the file, extension, content type)
KINDS = [
    (b"\xff\xd8\xff", ".jpg", "image/jpeg"),
    (b"\x89PNG\r\n\x1a\n", ".png", "image/png"),
    (b"%PDF-", ".pdf", "application/pdf"),
]
TYPES = {extension: content_type for _magic, extension, content_type in KINDS}
TYPES[".webp"] = "image/webp"


def _kind_of(head):
    """(extension, content type) for a supported file, else None."""
    for magic, extension, content_type in KINDS:
        if head.startswith(magic):
            return extension, content_type
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return ".webp", "image/webp"
    return None


def _remove_file(entry):
    if entry.receipt:
        entry.receipt.delete(save=False)


@receiver(post_delete, sender=Transaction)
def _drop_receipt_with_entry(sender, instance, **kwargs):
    # Covers every way an entry goes: one at a time, an undone import or a reset.
    _remove_file(instance)


class ReceiptView(APIView):
    """GET sends the receipt, POST (field "file") adds or replaces it,
    DELETE removes it."""

    permission_classes = [IsHouseholdMember]
    parser_classes = [MultiPartParser]

    def _entry(self, request, pk):
        return Transaction.objects.filter(household=request.household, pk=pk).first()

    def get(self, request, pk):
        entry = self._entry(request, pk)
        if entry is None or not entry.receipt:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        extension = "." + entry.receipt.name.rsplit(".", 1)[-1].lower()
        try:
            handle = entry.receipt.open("rb")
        except FileNotFoundError:
            return Response({"detail": "The receipt file is missing from the data folder."},
                            status=status.HTTP_404_NOT_FOUND)
        response = FileResponse(handle, content_type=TYPES.get(extension, "application/octet-stream"),
                                filename=f"receipt-{entry.id}{extension}")
        response["Content-Disposition"] = response["Content-Disposition"].replace(
            "attachment", "inline")
        response["X-Content-Type-Options"] = "nosniff"
        return response

    def post(self, request, pk):
        entry = self._entry(request, pk)
        if entry is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        upload = request.FILES.get("file")
        if upload is None:
            return Response({"file": ["Choose a photo or PDF of the receipt."]},
                            status=status.HTTP_400_BAD_REQUEST)
        if upload.size > MAX_BYTES:
            return Response({"file": ["That file is larger than 5 MB."]},
                            status=status.HTTP_400_BAD_REQUEST)
        data = upload.read()
        kind = _kind_of(data[:16])
        if kind is None:
            return Response({"file": ["Use a JPG, PNG, WebP photo or a PDF."]},
                            status=status.HTTP_400_BAD_REQUEST)
        ensure_open(request.household, entry.date)
        _remove_file(entry)
        entry.receipt.save(f"{secrets.token_hex(16)}{kind[0]}", ContentFile(data), save=False)
        entry.save(update_fields=["receipt"])
        mirror_receipts()
        return Response({"has_receipt": True}, status=status.HTTP_201_CREATED)

    def delete(self, request, pk):
        entry = self._entry(request, pk)
        if entry is None or not entry.receipt:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        ensure_open(request.household, entry.date)
        _remove_file(entry)
        entry.receipt = ""
        entry.save(update_fields=["receipt"])
        return Response(status=status.HTTP_204_NO_CONTENT)
