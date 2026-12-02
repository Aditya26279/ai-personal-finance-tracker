import io
from xml.sax.saxutils import escape
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from reportlab.graphics.shapes import Drawing, Rect, String
from .finance import category_totals
from .ledger import csv_text

REPORTS = {
    "monthly": "Monthly financial report", "annual": "Annual financial report",
    "categories": "Category expense report", "cash-flow": "Income and expense report",
    "budgets": "Budget performance report", "goals": "Savings goal report", "forecast": "Expense forecasting report",
}

def report_sections(kind, stats, transactions, goals, prediction, budgets):
    yield ("Summary", ["Metric", "Value"], [
        {"Metric": "Income", "Value": stats["income"]}, {"Metric": "Expenses", "Value": stats["expense"]},
        {"Metric": "Net savings", "Value": stats["savings"]}, {"Metric": "Closing recorded balance", "Value": stats["details"][-1]["savings"]}])
    if kind in {"monthly", "annual", "cash-flow"}:
        yield "Cash flow by period", ["period", "income", "expense", "savings"], stats["details"]
    if kind in {"monthly", "annual", "categories"}:
        yield "Expense categories", ["category", "amount"], category_totals(transactions)
    if kind == "budgets":
        yield "Budget utilization", ["month", "category", "amount", "spent", "remaining", "utilization"], budgets
    if kind == "goals":
        yield "Savings goals", ["title", "target", "amount", "saved", "required", "projected"], goals
    if kind == "forecast":
        yield "Forecast summary", ["period", "estimate", "lower", "upper", "method", "history"], [
            dict(prediction["monthly"], period=prediction["next_month"]), dict(prediction["weekly"], period=prediction.get("next_week", "Next week"))]
        yield "Forecast by category", ["category", "estimate", "lower", "upper"], prediction["categories"]
        yield "Actual versus predicted", ["period", "actual", "predicted"], prediction["monthly"]["points"]
    yield "Current account insights", ["kind", "title", "detail"], stats["insights"]
    yield "Transactions", ["day", "title", "kind", "category", "amount", "payment"], transactions

def report_csv(sections):
    return "\ufeff" + "\r\n".join(f"{heading}\r\n{csv_text(items, columns).lstrip(chr(65279))}" for heading, columns, items in sections)

def report_pdf(heading, currency, start, end, sections, categories):
    output = io.BytesIO()
    styles = getSampleStyleSheet()
    story = [Paragraph("FinWise AI", styles["Title"]), Paragraph(heading, styles["Heading1"]),
             Paragraph(f"{start} to {end} · Values in {currency}", styles["Normal"]), Spacer(1, 14)]
    if categories:
        chart = Drawing(455, 26 + len(categories[:6]) * 18)
        scale = 220 / max(item["amount"] for item in categories)
        for i, item in enumerate(categories[:6]):
            y = chart.height - 18 - i * 18
            chart.add(String(0, y + 1, item["category"], fontSize=8))
            chart.add(Rect(130, y, item["amount"] * scale, 10, fillColor=colors.HexColor("#078166"), strokeColor=None))
            chart.add(String(140 + item["amount"] * scale, y + 1, f"{item['amount']:,.2f}", fontSize=8))
        story.extend([Paragraph("Top expense categories", styles["Heading2"]), chart])
    for title, columns, rows in sections:
        story.append(Paragraph(title, styles["Heading2"]))
        if not rows:
            story.append(Paragraph("No records for this report section.", styles["Normal"]))
            continue
        def cell(value):
            return Paragraph(escape(str(value if value is not None else "—").replace("₹", "INR ")), styles["BodyText"])
        data = [[cell(column.replace("_", " ").title()) for column in columns]]
        data.extend([cell(item.get(column)) for column in columns] for item in rows)
        widths = [455 / len(columns)] * len(columns)
        if columns == ["kind", "title", "detail"]:
            widths = [103, 132, 220]
        table = Table(data, colWidths=widths, repeatRows=1, splitInRow=1)
        table.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#dff7ef")),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f3f6f7")]),
            ("VALIGN", (0, 0), (-1, -1), "TOP"), ("BOTTOMPADDING", (0, 0), (-1, -1), 6)]))
        story.append(table)
    SimpleDocTemplate(output, title=heading, leftMargin=65, rightMargin=65).build(story)
    return output.getvalue()

