import unittest
from unittest.mock import patch

from ledger_parser import detect_ledger_metadata, parse_sppu_ledger


class LedgerMetadataTests(unittest.TestCase):
    def test_detects_roman_and_numeric_semesters(self):
        cases = {
            "Semester I Examination 2025-2026": "1",
            "Semester IV": "4",
            "Semester VI": "6",
            "SPPU Sem 2 Result 2024/25": "2",
        }

        for text, expected in cases.items():
            with self.subTest(text=text):
                self.assertEqual(detect_ledger_metadata(text)["semester"], expected)

    def test_does_not_infer_semester_from_subject_line(self):
        metadata = detect_ledger_metadata("314331 Sem : III * Signals and Systems")
        self.assertIsNone(metadata["semester"])
        self.assertEqual(metadata["semester_confidence"], "missing")

    def test_academic_year_is_not_mistaken_for_exam_session(self):
        metadata = detect_ledger_metadata("Semester I Examination 2025-2026")
        self.assertEqual(metadata["academic_year"], "2025-2026")
        self.assertIsNone(metadata["examination_session"])

    def test_missing_semester_stays_unclassified(self):
        metadata = detect_ledger_metadata("Student Result Ledger 2026")
        self.assertIsNone(metadata["semester"])
        self.assertEqual(metadata["semester_confidence"], "missing")

    def test_semester_header_is_not_added_to_subject_name(self):
        ledger_text = (
            "SEAT NO : ABC123 Name : Example Student Mother : Parent PRN : PRN123\n"
            "Sem : III\n"
            "2303101 * Signals and Systems 56/60 5/5 5/5 66/70 A\n"
        )
        with patch("ledger_parser.extract_text_horizontal", return_value=ledger_text):
            students = parse_sppu_ledger("unused.pdf")

        self.assertEqual(len(students), 1)
        self.assertEqual(
            [subject["subject_name"] for subject in students[0]["subjects_list"]],
            ["Signals and Systems"],
        )

    def test_subject_marker_prevents_previous_line_from_becoming_a_prefix(self):
        ledger_text = (
            "SEAT NO : ABC123 Name : Example Student Mother : Parent PRN : PRN123\n"
            "German\n"
            "0311101 * Universal Human Values 56/60 5/5 5/5 66/70 A\n"
        )
        with patch("ledger_parser.extract_text_horizontal", return_value=ledger_text):
            students = parse_sppu_ledger("unused.pdf")

        self.assertEqual(
            [subject["subject_name"] for subject in students[0]["subjects_list"]],
            ["Universal Human Values"],
        )

    def test_duplicate_subject_components_fail_if_any_component_fails(self):
        ledger_text = (
            "SEAT NO : ABC123 Name : Example Student Mother : Parent PRN : PRN123\n"
            "2303101 * Signals and Systems 40/100 40 3 F\n"
            "2303101 * Signals and Systems 45/50 45 4 A\n"
        )
        with patch("ledger_parser.extract_text_horizontal", return_value=ledger_text):
            students = parse_sppu_ledger("unused.pdf")

        subjects = students[0]["subjects_list"]
        self.assertEqual(len(subjects), 1)
        self.assertEqual(subjects[0]["status"], "Fail")
        self.assertEqual(subjects[0]["marks"], "85/150")
        self.assertEqual(students[0]["status"], "Fail")

    def test_duplicate_subject_components_stay_unknown_if_one_is_absent(self):
        ledger_text = (
            "SEAT NO : ABC123 Name : Example Student Mother : Parent PRN : PRN123\n"
            "2303101 * Signals and Systems 40/100 40 3 A\n"
            "2303101 * Signals and Systems AB 0 0 Ab\n"
        )
        with patch("ledger_parser.extract_text_horizontal", return_value=ledger_text):
            students = parse_sppu_ledger("unused.pdf")

        subjects = students[0]["subjects_list"]
        self.assertEqual(len(subjects), 1)
        self.assertEqual(subjects[0]["status"], "Unknown")
        self.assertEqual(students[0]["status"], "Unknown")


if __name__ == "__main__":
    unittest.main()
