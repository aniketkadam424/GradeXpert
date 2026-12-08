from flask import Flask, request, jsonify
from flask_cors import CORS
import os
import re
import tempfile
from co_components import component_rows
from ledger_parser import (
    extract_text_horizontal,
    detect_ledger_metadata,
    parse_sppu_ledger,
    generate_excel_from_data,
)

app = Flask(__name__)
CORS(app)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(os.path.dirname(BASE_DIR))
UPLOADS_DIR = os.path.join(ROOT_DIR, 'uploads')
GENERATED_DIR = os.path.join(ROOT_DIR, 'generated')

os.makedirs(UPLOADS_DIR, exist_ok=True)
os.makedirs(GENERATED_DIR, exist_ok=True)

@app.route('/health', methods=['GET'])
def health():
    return jsonify({"status": "ok", "service": "python-parser"})

@app.route('/parse', methods=['POST'])
def parse_ledger():
    if 'ledger' not in request.files:
        return jsonify({"error": "No file part"}), 400
    
    file = request.files['ledger']
    if file.filename == '':
        return jsonify({"error": "No selected file"}), 400
    
    upload_id = request.form.get('upload_id')
    if not re.fullmatch(r'[0-9a-f-]{1,64}', upload_id or ''):
        return jsonify({"error": "Missing upload_id"}), 400

    with tempfile.NamedTemporaryFile(dir=UPLOADS_DIR, suffix=".pdf", delete=False) as tmp:
        temp_pdf_path = tmp.name
    try:
        file.save(temp_pdf_path)
        
        full_text = extract_text_horizontal(temp_pdf_path)
        metadata = detect_ledger_metadata(full_text)
        students = parse_sppu_ledger(temp_pdf_path)
        ledger_components = component_rows(full_text)
        for student in students:
            by_code = ledger_components.get(student["seat_no"].upper(), {})
            for subject in student["subjects_list"]:
                subject["external"] = by_code.get(subject["subject_code"].upper(), {})
        
        excel_filename = f"report_{upload_id}.xlsx"
        excel_path = os.path.join(GENERATED_DIR, excel_filename)
        generate_excel_from_data(students, excel_path)
        

        return jsonify({
            "success": True,
            "upload_id": upload_id,
            "students": students,
            "metadata": metadata
        })
        
    except Exception as e:
        import traceback
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500

    finally:
        os.remove(temp_pdf_path)

if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5002))
    app.run(host='0.0.0.0', port=port, debug=False)
