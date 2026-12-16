.PHONY: test run-node1 run-node2 run-ui demo

test:
	pytest backend/tests

run-node1:
	uvicorn backend.server.main:app --reload --port 8001

run-node2:
	uvicorn backend.server.main:app --reload --port 8002

run-ui:
	cd explorer && npm run dev

demo:
	python3 scripts/demo.py
