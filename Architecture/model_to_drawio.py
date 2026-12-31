import json, html

C = {
 "ui":("#FDF0E6","#C27A45"),"api":("#E8F0FA","#5B8BC6"),"core":("#F0F0FA","#8A8ACD"),
 "upi":("#F2EAFB","#9A6ED0"),"ev":("#E4F5EC","#5E9C76"),"data":("#FDF2E8","#C57A40"),
 "sec":("#FDECEC","#C0504D"),"inf":("#F5F5F5","#888888"),"hyp":("#EEF4FA","#2F5597"),
 "ext":("#FDF1E7","#C77E47"),"gate":("#FFF4E5","#B45309"),
}
W, H = 3800, 3760
cells = []
cid = [10]
def nid():
    cid[0] += 1
    return f"c{cid[0]}"

def style(kind, key, dashed=False, font=15):
    f, s = C.get(key, ("#FFFFFF", "#888888"))
    if kind == "zone":
        st = f"rounded=1;whiteSpace=wrap;html=1;arcSize=2;fillColor={f};strokeColor={s};strokeWidth=2;verticalAlign=top;align=left;spacingLeft=10;spacingTop=6;fontStyle=1;fontSize=19;fontColor={s};dashed={'1' if dashed else '0'};"
    else:
        st = f"rounded=1;whiteSpace=wrap;html=1;arcSize=8;fillColor=#FFFFFF;strokeColor={s};strokeWidth=1.4;fontSize={font};verticalAlign=middle;"
    return st

model = json.load(open("model_v11.json"))
for o in model:
    if o["t"] == "zone":
        i = nid()
        cells.append(f'<mxCell id="{i}" value="{html.escape(o["label"])}" style="{style("zone",o["key"])}" vertex="1" parent="1"><mxGeometry x="{o["x"]}" y="{o["y"]}" width="{o["w"]}" height="{o["h"]}" as="geometry"/></mxCell>')
    elif o["t"] == "comp":
        i = nid()
        lab = o["label"] + ("<br><font style='font-size:11px;color:#5B6573'>" + html.escape(o["sub"] or "") + "</font>" if o.get("sub") else "")
        cells.append(f'<mxCell id="{i}" value="{html.escape(lab).replace("&amp;lt;br&amp;gt;","<br>").replace("&amp;lt;font","<font").replace("&amp;gt;",">")}" style="{style("comp",o["key"])}" vertex="1" parent="1"><mxGeometry x="{o["x"]}" y="{o["y"]}" width="{o["w"]}" height="{o["h"]}" as="geometry"/></mxCell>')
    elif o["t"] == "edge":
        i = nid()
        st = "endArrow=block;html=1;rounded=0;strokeWidth=2;strokeColor=#44546A;" + ("dashed=1;dashPattern=9 6;" if o["dash"] else "")
        cells.append(f'<mxCell id="{i}" value="{html.escape(o["label"] or "")}" style="{st}" edge="1" parent="1"><mxGeometry relative="1" as="geometry"><mxPoint x="{o["x1"]}" y="{o["y1"]}" as="sourcePoint"/><mxPoint x="{o["x2"]}" y="{o["y2"]}" as="targetPoint"/></mxGeometry></mxCell>')

xml = f'''<mxfile host="Nelabs" modified="2026-12-03T00:00:00.000Z" agent="Hermes" version="24.0.0">
  <diagram id="master-v11" name="Master System Architecture v1.1">
    <mxGraphModel dx="2400" dy="1600" grid="1" gridSize="20" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="{W}" pageHeight="{H}" math="0" shadow="0">
      <root>
        <mxCell id="0"/>
        <mxCell id="1" parent="0"/>
        {chr(10).join("        "+c for c in cells)}
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
'''
open("master_architecture_v1.1.drawio", "w").write(xml)
print("cells:", len(cells), "bytes:", len(xml))
