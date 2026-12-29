'use strict'

const test = require('tape-catch')
const filter = require('stream-filter')

const data = require('.')
const compute = require('./build')

const assertValidTimestamp = (test, t) => {
	test.equal(typeof t, 'number')
	test.ok(t > 1400000000, 'timestamp seems to be too small')
}



test('only merge departures with the same shape', (t) => {
	const shapes = ['007', '008', '007', '', undefined]
	// The first two trips leave at the same time but take different paths.
	const hours = [0, 0, 2, 3, 4]
	const trips = shapes.map((shape_id, i) => ({
		trip_id: String(i), route_id: 'r', service_id: 's', shape_id
	}))
	const rows = {
		routes: [{route_id: 'r', route_type: '700', agency_id: 'a'}],
		calendar_dates: [{service_id: 's', date: '20240101', exception_type: '1'}],
		trips,
		stop_times: trips.flatMap(({trip_id}) => ['a', 'b'].map((stop_id, i) => ({
			trip_id, stop_id, stop_sequence: String(i),
			arrival_time: `0${hours[trip_id]}:0${i}:00`,
			departure_time: `0${hours[trip_id]}:0${i}:00`
		})))
	}
	const readFile = async function* (file) {
		yield* rows[file] || []
	}

	compute(readFile).then(({routeSchedules}) => {
		const schedules = Object.values(routeSchedules)
		const midnight = Date.parse('2024-01-01T00:00:00+01:00') / 1000
		t.equal(schedules.length, 3)
		t.equal(new Set(schedules.map(s => s.route.id)).size, 1, 'same route ID')
		t.equal(new Set(schedules.map(s => s.id)).size, 1, 'same schedule ID')
		for (const [shape, offsets] of [['007', [0, 2]], ['008', [0]], [undefined, [3, 4]]]) {
			const schedule = schedules.find(s => s.shape === shape)
			t.ok(schedule, 'schedule for shape ' + shape)
			if (schedule) t.deepEqual(schedule.starts, offsets.map(h => midnight + h * 3600))
		}
		t.end()
	}).catch(t.fail)
})

test('load single line', (t) => {
	t.plan(5)

	data.lines(true, '17525_400')
	.then((lines) => {
		const line = lines.find((line) => line.id === '17525_400')
		t.ok(line, 'line does not exist')

		t.equal(typeof line.name, 'string')
		t.equal(typeof line.type, 'string')
		t.equal(typeof line.weight, 'number')
		t.ok(line.weight > 10000)
	})
	.catch(t.fail)
})

test('load multiple schedules', (t) => {
	data.schedules()
	.pipe(filter.obj((sched) => sched.route.line === '17525_400'))
	.on('data', (sched) => {
		const route = sched.route

		t.ok(Array.isArray(route.stops), 'stops is not an array')
		for (let stop of route.stops) t.equal(typeof stop, 'string')

		t.ok(Array.isArray(sched.starts), 'starts is not an array')
		for (let ts of sched.starts) assertValidTimestamp(t, ts)

		t.ok(Array.isArray(sched.sequence), 'sequence is not an array')
		for (let item of sched.sequence) {
			t.equal(typeof item.departure, 'number')
			if ('arrival' in item) t.equal(typeof item.arrival, 'number')
		}
	})
	.on('end', () => t.end())
})
