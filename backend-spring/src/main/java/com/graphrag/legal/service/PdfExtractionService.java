package com.graphrag.legal.service;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.charset.StandardCharsets;

@Service
public class PdfExtractionService {

    public record ExtractedPdf(String text, int pageCount) {}

    public ExtractedPdf extractText(byte[] pdfBytes) {
        if (pdfBytes == null || pdfBytes.length == 0) {
            throw new IllegalArgumentException("Uploaded PDF file is empty.");
        }

        String header = new String(pdfBytes, 0, Math.min(pdfBytes.length, 5), StandardCharsets.US_ASCII);
        if (!"%PDF-".equals(header)) {
            throw new IllegalArgumentException("Invalid PDF file (missing %PDF header).");
        }

        try (PDDocument document = Loader.loadPDF(pdfBytes)) {
            PDFTextStripper stripper = new PDFTextStripper();
            String rawText = stripper.getText(document);
            String normalized = rawText == null ? "" : rawText
                    .replace("\r\n", "\n")
                    .replaceAll("[ \\t]+", " ")
                    .replaceAll("\\n{3,}", "\n\n")
                    .trim();

            if (normalized.length() < 40) {
                throw new IllegalArgumentException(
                        "Extracted PDF text is empty or scanned image without OCR layer (minimum 40 characters required)."
                );
            }
            return new ExtractedPdf(normalized, Math.max(1, document.getNumberOfPages()));
        } catch (IOException ex) {
            throw new IllegalArgumentException("Failed to parse PDF document: " + ex.getMessage(), ex);
        }
    }
}
