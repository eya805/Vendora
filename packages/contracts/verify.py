"""Offline checks of the published contract and fixtures. No HTTP calls."""
from pathlib import Path
import json
from collections import Counter
import yaml
from jsonschema import Draft202012Validator, FormatChecker

base = Path(__file__).resolve().parent
api = yaml.safe_load((base / 'openapi.yaml').read_text(encoding='utf-8'))
cases = json.loads((base / 'examples.json').read_text(encoding='utf-8'))
arch = (base / 'ARCHITECTURE.md').read_text(encoding='utf-8')
catalog = (base / 'ENDPOINTS.md').read_text(encoding='utf-8')
ops = {(verb.upper(), url): op for url, methods in api['paths'].items()
       for verb, op in methods.items()}
assert len(ops) == len(set(o['operationId'] for o in ops.values())) == 182
assert Counter(o['x-phase'] for o in ops.values()) == {'P0': 4, 'P1': 128, 'P2': 50}
assert {k for k, o in ops.items() if o['x-phase'] == 'P0'} == {
    ('GET', '/products'), ('POST', '/products'), ('POST', '/sales'), ('POST', '/purchases')}
assert {f'A{i:02}' for i in range(1,20)} <= {o['tags'][0] for o in ops.values()}
for (method, url), op in ops.items():
    assert op['operationId'] in catalog and method+' '+url in catalog
    if url.startswith('/admin/'):
        assert op['operationId'] in arch and op['x-scope'] in ('operator','public')
    assert bool(op['security']) == (op['x-scope'] != 'public')
    if op['x-scope'] == 'tenant':
        assert op['security'] == [{'User': []}]
    if op['x-scope'] == 'operator':
        assert next(iter(op['security'][0])) in {'Operator', 'AdminRefresh'}
    if op['x-permission'] == 'refresh':
        assert any(p['name']=='X-Vendora-Client' and p['required'] for p in op['parameters'])
        assert any(p['name']=='X-CSRF-Token' and not p['required'] for p in op['parameters'])

def check(schema, value, *, invalid=False):
    v = Draft202012Validator({'components':api['components'], **schema},
                              format_checker=FormatChecker())
    if invalid:
        assert not v.is_valid(value), ('Unexpectedly valid input', value)
    else:
        v.validate(value)

def content(item):
    if '$ref' in item:
        item = api['components']['responses'][item['$ref'].split('/')[-1]]
    return item['content']['application/json']['schema']

for case in cases:
    op = ops[case['method'], case['path']]
    for p in op['parameters']:
        source = case[{'query':'query', 'header':'headers','path':'params'}[p['in']]]
        assert not p['required'] or p['name'] in source, case['label']
        if p['name'] in source:
            check(p['schema'],source[p['name']])
    if op['security']:
        assert case['headers']['Authorization'].startswith('Bearer ')
    if 'requestBody' in op:
        check(content(op['requestBody']),case['body'])
    else:
        assert case['body'] is None
    check(content(op['responses'][str(case['status'])]),case['response'])

sales = [c for c in cases if c['path']=='/sales' and c['status']==200]
assert len(sales)==2
protected = {'costOfGoods','grossProfit','afterDelivery'}
assert protected <= sales[0]['response']['data'].keys()
assert not protected.intersection(sales[1]['response']['data'])
schema = content(ops['POST','/sales']['requestBody'])
for bad in (dict(quantity=0),dict(quantity=-1),dict(unitPrice=29.0),dict(unitPrice='29.123'),
            dict(tenantId=sales[0]['body']['productId']),dict(grossProfit='999.00')):
    check(schema, {**sales[0]['body'], **bad}, invalid=True)
assert {'INSUFFICIENT_STOCK','ALREADY_REVIEWED','FORBIDDEN'} <= {
    c['response']['error']['code'] for c in cases if c['status']>=400}
mini = yaml.safe_load((base / "openapi-p0.yaml").read_text(encoding="utf-8"))
assert {(m.upper(),u):op for u,methods in mini["paths"].items() for m,op in methods.items()} == {key:op for key,op in ops.items() if op["x-phase"]=="P0"}
for kind, group in mini["components"].items():
    for key, val in group.items():
        assert val == api["components"][kind][key]
check({"$ref":"#/components/schemas/SaleLine"}, {"productId":sales[0]["body"]["productId"],"quantity":"0","unitPrice":"29.00","discount":"0.00"}, invalid=True)
print(f"OK: {len(ops)} operations, 19 admin screens, {len(cases)} fixtures, 7 malformed inputs rejected.")
